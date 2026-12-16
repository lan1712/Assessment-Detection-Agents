"""Worker HTTP boundary. Use the shared schemas without patching successful requests."""
import hashlib
import json
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import Event
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator, FormatChecker

from src.config import Settings
from src.main import create_app
from src.providers.mock_provider import MockProvider

URL = "/internal/v1/assess"
FIXTURES = Path(__file__).parents[1] / "fixtures"


def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def digest(data):
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    return hashlib.sha256(text.encode()).hexdigest()


def verify(folder, schema, response):
    validator = Draft202012Validator(load(folder / f"ai_{schema}.schema.json"),
                                    format_checker=FormatChecker())
    assert validator.is_valid(response.json())
    assert response.headers["cache-control"] == "no-store"


@pytest.fixture
def local():
    if not os.getenv("TV3_SCHEMA_DIR") or not os.getenv("TV3_SNAPSHOT_VECTORS"):
        pytest.skip("Set both TV3_SCHEMA_DIR and TV3_SNAPSHOT_VECTORS for RC2 tests")
    folder = Path(os.environ["TV3_SCHEMA_DIR"])
    vectors = load(Path(os.environ["TV3_SNAPSHOT_VECTORS"]))
    row = next(case for case in vectors["structural"] if case["expected_valid"]
               and case["schema"] == "ai_assessment_request.schema.json"
               and case["payload"]["mode"] == "OFFICIAL")
    payload = row["payload"]
    assert payload["snapshot"]["prompt_version"] == "v3"
    # The structural RC2 vector carries a placeholder, not an actual template hash.
    template = folder.parent / "prompts/v3.effective.md"
    payload["snapshot"]["prompt_sha256"] = hashlib.sha256(template.read_bytes()).hexdigest()
    rebind(payload)
    return folder, payload


@pytest.fixture
def worker(local, tmp_path):
    folder, payload = local
    script = load(FIXTURES / "scoring/scripts.json")["OFFICIAL"]
    script.append({"status": "OK", "candidate": load(FIXTURES / "viva/high_risk_sum.json")["questions"]})

    def start(replies=script, *, adapter="SCRIPT"):
        script_path = tmp_path / "mock.json"
        script_path.write_text(json.dumps({"OFFICIAL": replies}), encoding="utf-8")
        key = uuid4().hex
        app = create_app(Settings(key, uuid4(), schema_dir=folder, mock_script=script_path,
                                  mock_adapter=adapter))
        client = TestClient(app)
        headers = {"X-Internal-API-Key": key, "X-Request-ID": uuid4().hex}
        ready = client.get("/health/ready", headers=headers)
        assert ready.status_code == 200
        verify(folder, "readiness", ready)
        identity = ready.json()
        payload["request_id"] = headers["X-Request-ID"]
        binding = payload["binding"]
        for field in ("deployment_epoch", "service_instance_id"):
            binding[field] = identity[field]
        reservation = payload["budget_reservation"]
        reservation["binding"] = binding.copy()
        now = datetime.now(timezone.utc)
        reservation.update(reservation_id=str(uuid4()), created_at=now.isoformat(),
                           deadline_at=(now + timedelta(seconds=100)).isoformat())
        return client, headers, payload
    return start


def test_auth_before_body_and_no_leakage():
    key = uuid4().hex
    with TestClient(create_app(Settings(key, uuid4()))) as client:
        for headers in ({}, {"X-Internal-API-Key": "wrong"}):
            response = client.post(URL, content=b"PRIVATE", headers=headers)
            assert response.status_code == 401
            assert response.json()["success"] is False
            assert "PRIVATE" not in response.text
        assert client.post(URL, headers={"X-Internal-API-Key": key, "X-Request-ID": "check"},
                           json={}).status_code == 503


def test_official_result_and_single_use(worker, local):
    client, headers, payload = worker()
    snapshot = payload["snapshot"]
    example = load(FIXTURES / "scoring/input.json")
    snapshot.update(language="python", source_code=example["source"], problem_statement=example["problem"])
    sha = hashlib.sha256(snapshot["source_code"].encode()).hexdigest()
    for obj in (snapshot, snapshot["sandbox_evidence"], snapshot["static_evidence"]):
        obj["source_sha256"] = sha
    rebind(payload)
    response = client.post(URL, json=payload, headers=headers)
    assert response.status_code == 200, response.text
    verify(local[0], "assessment_response", response)
    data = response.json()["data"]
    assert data["binding"] == payload["binding"]
    assert data["reservation_id"] == payload["budget_reservation"]["reservation_id"]
    assert data["assessment"]["total_score"] == "5.50"
    assert len(data["assessment"]["viva_questions"]) == 2
    assert data["validation"]["tool_coverage"] == 3
    for trace in data["validation"]["tool_trace"]:
        assert trace["result_sha256"] == digest(snapshot[trace["tool_name"].removeprefix("get_")])
    assert data["usage"] == {"usage_complete": False, "settlement": None}
    assert response.headers["X-Request-ID"] == payload["request_id"]
    assert client.post(URL, json=payload, headers=headers).status_code == 409


def rebind(payload):
    payload["binding"]["snapshot_sha256"] = digest(payload["snapshot"])
    payload["budget_reservation"]["binding"] = payload["binding"].copy()


@pytest.mark.parametrize("change,status", [
    ("wrong_source", 422), ("wrong_score", 422), ("range", 422),
    ("stale", 409), ("epoch", 409), ("fence", 409), ("request_id", 409), ("hash", 409),
    ("profile", 409), ("expired", 504), ("budget", 422), ("provider", 422),
])
def test_reject_before_provider(worker, local, monkeypatch, change, status):
    client, headers, payload = worker()
    def unexpected(*args):
        pytest.fail("invalid request reached provider")
    monkeypatch.setattr(MockProvider, "generate", unexpected)
    snapshot = payload["snapshot"]
    binding = payload["binding"]
    grant = payload["budget_reservation"]
    match change:
        case "wrong_source": snapshot["source_code"] = "PRIVATE"
        case "wrong_score": snapshot["sandbox_evidence"]["correctness_score"] = "0.00"
        case "range": snapshot["similarity_evidence"]["matched_lines"][0]["to_line"] = 999
        case "stale": binding["service_instance_id"] = str(uuid4())
        case "epoch": binding["deployment_epoch"] = str(uuid4())
        case "request_id": headers["X-Request-ID"] = uuid4().hex
        case "profile": binding["profile_sha256"] = "0" * 64
        case "expired": grant["deadline_at"] = grant["created_at"]
        case "budget": grant["granted"]["llm_calls"] = 0
        case "provider": snapshot["model_profile"]["provider"] = "LIVE"
    rebind(payload)
    if change == "fence":
        grant["binding"]["fencing_token"] = "22"
    if change == "hash":
        binding["snapshot_sha256"] = grant["binding"]["snapshot_sha256"] = "e" * 64
    res = client.post(URL, headers=headers, json=payload)
    assert res.status_code == status, res.text
    verify(local[0], "error", res)
    assert "PRIVATE" not in res.text and headers["X-Internal-API-Key"] not in res.text


@pytest.mark.parametrize("field,value", [("prompt_sha256", "1" * 64), ("prompt_version", "v1"),
                                          ("prompt_version", "v2")])
def test_prompt_mismatch_before_admission(worker, local, monkeypatch, field, value):
    client, headers, payload = worker()
    payload["snapshot"][field] = value
    rebind(payload)
    monkeypatch.setattr(MockProvider, "generate", lambda *_: pytest.fail("unexpected provider call"))
    res = client.post(URL, headers=headers, json=payload)
    assert res.status_code == 409, res.text
    verify(local[0], "error", res)
    assert res.json()["attempt"] is None
    assert res.json()["error"]["code"] == "PROMPT_MISMATCH"


def test_review_required_before_generation(worker, local, monkeypatch):
    client, headers, payload = worker()
    payload["snapshot"]["problem_statement"] = "Contact person@example.invalid"
    rebind(payload)
    monkeypatch.setattr(MockProvider, "generate", lambda *_: pytest.fail("unexpected provider call"))
    res = client.post(URL, headers=headers, json=payload)
    assert res.status_code == 422
    verify(local[0], "error", res)
    assert res.json()["error"]["code"] == "SAFETY_REVIEW_REQUIRED"
    assert res.json()["error"]["retryable"] is False
    assert "person@example.invalid" not in res.text


@pytest.mark.parametrize("status,retryable", [("RATE_LIMIT", True), ("AUTH_ERROR", False)])
def test_provider_unavailable(worker, local, status, retryable):
    client, headers, payload = worker([{"status": status}])
    res = client.post(URL, headers=headers, json=payload)
    assert res.status_code == 503
    verify(local[0], "error", res)
    assert res.json()["error"]["code"] == "PROVIDER_UNAVAILABLE"
    assert res.json()["error"]["retryable"] is retryable
    assert "data" not in res.json()


def test_body_guards(worker):
    client, headers, _ = worker()
    headers["Content-Type"] = "application/json"
    for text in (b'{"a":1,"a":2}', b'{"a":NaN}', b'[]', b'\xff'):
        assert client.post(URL, headers=headers, content=text).status_code == 422
    chunks = iter([b"x" * (2**21), b"y" * (2**21 + 1)])
    assert client.post(URL, headers=headers, content=chunks).status_code == 413


def test_viva_uses_source_line_numbers_not_unicode_separators(worker, monkeypatch):
    client, headers, payload = worker()
    snap = payload["snapshot"]
    # A form feed within a comment does not create another physical source line.
    snap["source_code"] = "// first\fsecond\r\n"
    sha = hashlib.sha256(snap["source_code"].encode()).hexdigest()
    for obj in (snap, snap["sandbox_evidence"], snap["static_evidence"]):
        obj["source_sha256"] = sha
    snap["similarity_evidence"]["matched_lines"] = [{"from_line": 2, "to_line": 2}]
    rebind(payload)
    monkeypatch.setattr(MockProvider, "generate", lambda *_: pytest.fail("invalid line reached provider"))
    res = client.post(URL, headers=headers, json=payload)
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "INVALID_MATCHED_LINES"


@pytest.mark.parametrize("limit", ["llm_calls", "input_tokens", "output_tokens"])
def test_insufficient_allowance_never_returns_partial_assessment(worker, local, limit):
    client, headers, payload = worker()
    payload["budget_reservation"]["granted"][limit] = 1
    res = client.post(URL, headers=headers, json=payload)
    assert res.status_code == 422
    verify(local[0], "error", res)
    assert res.json()["error"]["code"] == "BUDGET_EXHAUSTED"
    assert "data" not in res.json()
    assert res.json()["attempt"]["settlement"] is None


def test_reservation_timestamp_must_include_timezone(worker):
    client, headers, payload = worker()
    payload["budget_reservation"]["created_at"] = "2026-12-10T00:00:00"
    res = client.post(URL, headers=headers, json=payload)
    assert res.status_code == 422
    assert res.json()["attempt"] is None


def test_timeout_records_consumed_reservation(worker, local):
    client, headers, payload = worker([{"status": "TIMEOUT"}])
    res = client.post(URL, headers=headers, json=payload)
    assert res.status_code == 504
    verify(local[0], "error", res)
    assert res.json()["attempt"]["reservation_id"] == payload["budget_reservation"]["reservation_id"]
    assert client.post(URL, headers=headers, json=payload).status_code == 409


@pytest.mark.parametrize("status,http,code", [
    ("TIMEOUT", 504, "PROVIDER_TIMEOUT"), ("RATE_LIMIT", 503, "PROVIDER_UNAVAILABLE"),
    ("AUTH_ERROR", 503, "PROVIDER_UNAVAILABLE")])
def test_gemini_mock_errors(worker, status, http, code):
    client, headers, payload = worker([{"status": status}], adapter="GEMINI")
    res = client.post(URL, headers=headers, json=payload)
    assert res.status_code == http
    assert res.json()["error"]["code"] == code
    assert "data" not in res.json()


def test_no_live_adapter(worker):
    with pytest.raises(ValueError, match="INVALID_MOCK_ADAPTER"):
        worker(adapter="LIVE")


def test_gemini_mock_repair_respects_call_budget(worker):
    replies = load(FIXTURES / "scoring/scripts.json")["OFFICIAL"]
    client, headers, payload = worker([{"status": "INVALID_JSON"}, *replies], adapter="GEMINI")
    payload["budget_reservation"]["granted"].update(llm_calls=1, repair_rounds=1)
    res = client.post(URL, headers=headers, json=payload)
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "BUDGET_EXHAUSTED"
    assert "data" not in res.json()
    assert client.post(URL, headers=headers, json=payload).status_code == 409


def test_explicit_mock_mode_required(monkeypatch):
    monkeypatch.setenv("AI_HARNESS_LOCAL_KEY", uuid4().hex)
    monkeypatch.setenv("AI_HARNESS_LOCAL_EPOCH", str(uuid4()))
    monkeypatch.setenv("AI_HARNESS_MOCK_SCRIPT", "synthetic.json")
    monkeypatch.delenv("AI_HARNESS_MODE", raising=False)
    with pytest.raises(ValueError, match="MOCK"):
        Settings.from_env()


@pytest.mark.parametrize("adapter", ["SCRIPT", "GEMINI"])
@pytest.mark.parametrize("allowance", [0, 1])
def test_low_risk_unsafe_feedback_repair(worker, local, allowance, adapter):
    replies = load(FIXTURES / "scoring/scripts.json")["OFFICIAL"]
    replies.insert(1, {"status": "OK", "candidate": {"feedback_for_student": "```solution```"}})
    client, headers, payload = worker(replies, adapter=adapter)
    payload["budget_reservation"]["granted"]["repair_rounds"] = allowance
    payload["snapshot"]["similarity_evidence"].update(
        risk_level="low", matched_lines=[], max_similarity="0.00")
    rebind(payload)
    res = client.post(URL, json=payload, headers=headers)
    assert "```solution" not in res.text
    if not allowance:
        assert res.status_code == 422
        assert res.json()["error"]["code"] == "VALIDATION_EXHAUSTED"
        return
    assert res.status_code == 200, res.text
    verify(local[0], "assessment_response", res)
    data = res.json()["data"]
    assert data["assessment"]["plagiarism_flag"] is False
    assert data["assessment"]["viva_questions"] == []
    assert data["validation"]["first_pass_status"] == "FAILED"
    assert data["validation"]["error_codes"] == ["FEEDBACK_UNSAFE"]
    assert data["validation"]["repair_rounds_used"] == 1


def test_parallel_attempts_do_not_double_consume(worker, monkeypatch):
    client, headers, payload = worker()
    started, release = Event(), Event()
    original = MockProvider.generate

    def pause(provider, prompt):
        started.set()
        assert release.wait(5)
        return original(provider, prompt)

    monkeypatch.setattr(MockProvider, "generate", pause)
    with ThreadPoolExecutor(max_workers=1) as pool:
        first = pool.submit(client.post, URL, json=payload, headers=headers)
        try:
            assert started.wait(5)
            busy = client.post(URL, json=payload, headers=headers)
            assert busy.status_code == 503
            assert busy.json()["error"]["code"] == "HARNESS_BUSY"
            assert busy.json()["attempt"] is None
        finally:
            release.set()
        assert first.result().status_code == 200
    assert client.post(URL, json=payload, headers=headers).status_code == 409


def test_reject_missing_request_id_and_duplicate_auth(worker):
    client, headers, payload = worker()
    key = headers["X-Internal-API-Key"]
    assert client.post(URL, json=payload, headers={"X-Internal-API-Key": key}).status_code == 422
    dup = [*headers.items(), ("X-Internal-API-Key", key)]
    assert client.post(URL, json=payload, headers=dup).status_code == 401


@pytest.mark.parametrize("field", ["sandbox_evidence", "static_evidence", "similarity_evidence"])
def test_each_required_evidence_rejected(worker, field):
    client, headers, payload = worker()
    payload["snapshot"][field] = None
    rebind(payload)
    assert client.post(URL, json=payload, headers=headers).status_code == 422


def model_providers(doc, name):
    props = doc["properties"]
    if name == "ai_assessment_request":
        props = props["snapshot"]["properties"]
    return props["model_profile"]["properties"]["provider"]["enum"]


@pytest.mark.parametrize("name", ["ai_assessment_request", "t6_evidence_snapshot"])
def test_repo_model_providers(name):
    schemas = Path(__file__).resolve().parents[4] / "contracts/ai-harness/schemas"
    providers = model_providers(load(schemas / f"{name}.schema.json"), name)
    assert set(providers) == {"OPENAI", "ANTHROPIC", "MOCK", "GEMINI"}


@pytest.fixture
def gemini_worker(local, monkeypatch):
    import httpx
    from src.providers.gemini import MODEL
    from src.providers.gemini_worker import sample_digest

    folder, payload = local
    snap = payload["snapshot"]
    snap["model_profile"].update(provider="GEMINI", model_id=MODEL)
    snap["profile_sha256"] = digest(snap["model_profile"])
    payload["binding"]["profile_sha256"] = snap["profile_sha256"]
    payload["budget_reservation"]["granted"]["cost_micro_usd"] = "0"
    env = {
        "AI_HARNESS_LOCAL_KEY": uuid4().hex, "AI_HARNESS_LOCAL_EPOCH": str(uuid4()),
        "AI_HARNESS_MODE": "GEMINI", "TV3_SCHEMA_DIR": str(folder),
        "GEMINI_API_KEY": "synthetic-key", "GEMINI_VERIFY_TOKEN": "synthetic-token",
        "GEMINI_PROJECT_NUMBER": "123456789012", "GEMINI_KEY_ID": "demo-key",
        "AI_HARNESS_SYNTHETIC_SHA256": sample_digest(snap),
    }
    for name in ("AI_HARNESS_MOCK_SCRIPT", "AI_HARNESS_MOCK_ADAPTER", "GEMINI_MODEL"):
        monkeypatch.delenv(name, raising=False)
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(MockProvider, "generate", lambda *_: pytest.fail("silent fallback"))
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", lambda *_: pytest.fail("network"))

    def send(scenario, *, via_adapter=None):
        replies = load(FIXTURES / "scoring/scripts.json")["OFFICIAL"]
        replies.append({"candidate": load(FIXTURES / "viva/high_risk_sum.json")["questions"]})
        hosts = []

        def respond(_, request):
            host = request.url.host
            hosts.append(host)
            if request.method == "GET":
                assert request.headers["authorization"] == "Bearer synthetic-token"
                assert "x-goog-api-key" not in request.headers
                if host == "cloudbilling.googleapis.com":
                    if scenario == "linked":
                        return httpx.Response(200, json={"billingEnabled": False,
                                                         "billingAccountName": "billingAccounts/demo"})
                    if scenario == "unknown":
                        return httpx.Response(200, json={})
                    if scenario == "denied":
                        return httpx.Response(403)
                    return httpx.Response(200, json={"billingEnabled": scenario == "paid",
                                                     "billingAccountName": ""})
                assert host == "apikeys.googleapis.com"
                return httpx.Response(200, json={"keyString": "other" if scenario == "wrong-key" else "synthetic-key"})
            assert host == "generativelanguage.googleapis.com"
            assert request.headers["x-goog-api-key"] == "synthetic-key"
            assert "authorization" not in request.headers
            for item in ("submission_id", "test_case_id", "diagnostics", "ai_explanation",
                         "synthetic-token", "synthetic-key", "style_issues", "report_url"):
                assert item not in request.content.decode()
            if scenario == "timeout":
                raise httpx.ReadTimeout("private", request=request)
            if scenario == "viva-quota" and len(replies) == 1:
                return httpx.Response(429, text="private")
            if scenario in ("quota", "auth", "down"):
                return httpx.Response({"quota": 429, "auth": 403, "down": 500}[scenario], text="private")
            text = json.dumps(replies.pop(0)["candidate"])
            return httpx.Response(200, json={"candidates": [{"finishReason": "STOP",
                "content": {"parts": [{"text": text}]}}]})

        monkeypatch.setattr(httpx.HTTPTransport, "handle_request", respond)
        with TestClient(create_app()) as client:
            headers = {"X-Internal-API-Key": env["AI_HARNESS_LOCAL_KEY"], "X-Request-ID": uuid4().hex}
            ready = client.get("/health/ready", headers=headers).json()
            payload["request_id"] = headers["X-Request-ID"]
            for field in ("deployment_epoch", "service_instance_id"):
                payload["binding"][field] = ready[field]
            now = datetime.now(timezone.utc)
            payload["budget_reservation"].update(reservation_id=str(uuid4()), created_at=now.isoformat(),
                                                  deadline_at=(now + timedelta(seconds=120)).isoformat())
            rebind(payload)
            if via_adapter:
                via_adapter(client.app, env["AI_HARNESS_LOCAL_KEY"], payload, scenario)
                return hosts
            response = client.post(URL, json=payload, headers=headers)
            verify(folder, "assessment_response" if response.status_code == 200 else "error", response)
            return response, hosts
    return send


def test_gemini_worker_success(gemini_worker):
    response, hosts = gemini_worker("ok")
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["validation"]["tool_coverage"] == 3
    assert data["assessment"]["total_score"] == "5.50"
    assert len(data["assessment"]["viva_questions"]) == 2
    assert hosts.count("generativelanguage.googleapis.com") == 3
    assert hosts.count("cloudbilling.googleapis.com") == 3


@pytest.mark.parametrize("scenario", ["ok", "viva-quota"])
def test_tv6_gemini_adapter(gemini_worker, loopback_server, scenario):
    """Run the reviewed TV6 client against this Harness, with Google HTTP intercepted."""
    import subprocess

    if not os.getenv("TV6_BACKEND_DIR"):
        pytest.skip("Set TV6_BACKEND_DIR to the reviewed TV6 apps/backend checkout")
    backend = Path(os.environ["TV6_BACKEND_DIR"]).resolve(strict=True)
    adapter = backend / "src/integrations/ai-harness/ai-harness-adapter.ts"
    assert adapter.is_file()

    def exercise(app, key, payload, scenario):
        with loopback_server(app) as port:
            packet = {"port": port, "apiKey": key, "request": payload, "scenario": scenario}
            # Pass only the synthetic internal credential. No Google secrets or private paths.
            env = {k: os.environ[k] for k in ("PATH", "SystemRoot", "TEMP", "TMP") if k in os.environ}
            script = Path(__file__).with_name("tv6_adapter.mjs").resolve()
            subprocess.run(["node", "--import", "tsx", str(script)], cwd=backend,
                           input=json.dumps(packet).encode(), env=env, check=True, timeout=25)

    hosts = gemini_worker(scenario, via_adapter=exercise)
    assert hosts == ["cloudbilling.googleapis.com", "apikeys.googleapis.com",
                     "generativelanguage.googleapis.com"] * 3


@pytest.mark.parametrize("scenario,status,code", [
    ("linked", 503, "FREE_TIER_UNVERIFIED"), ("unknown", 503, "FREE_TIER_UNVERIFIED"),
    ("paid", 503, "FREE_TIER_UNVERIFIED"), ("denied", 503, "FREE_TIER_UNVERIFIED"),
    ("wrong-key", 503, "FREE_TIER_UNVERIFIED"), ("timeout", 504, "PROVIDER_TIMEOUT"),
    ("quota", 503, "GEMINI_QUOTA_EXCEEDED"), ("auth", 503, "GEMINI_AUTH_ERROR"),
    ("down", 503, "GEMINI_UNAVAILABLE"), ("viva-quota", 503, "GEMINI_QUOTA_EXCEEDED"),
])
def test_gemini_no_fallback(gemini_worker, scenario, status, code):
    response, hosts = gemini_worker(scenario)
    assert response.status_code == status, response.text
    assert response.json()["error"]["code"] == code
    assert "data" not in response.json() and "private" not in response.text
    expected = 0 if code == "FREE_TIER_UNVERIFIED" else 3 if scenario == "viva-quota" else 1
    assert hosts.count("generativelanguage.googleapis.com") == expected


def test_gemini_unapproved_input(local, gemini_worker):
    local[1]["snapshot"]["problem_statement"] += " changed"
    response, hosts = gemini_worker("ok")
    assert response.status_code == 422 and not hosts
    assert response.json()["error"]["code"] == "SYNTHETIC_SAMPLE_REQUIRED"


@pytest.mark.parametrize("name", ["ai_assessment_request", "t6_evidence_snapshot"])
def test_gemini_needs_reviewed_schema(gemini_worker, local, tmp_path, monkeypatch, name):
    import shutil

    # Simulate one outdated schema without modifying the shared kit.
    folder, _ = local
    for sub in ("config", "prompts"):
        shutil.copytree(folder.parent / sub, tmp_path / sub)
    schemas = shutil.copytree(folder, tmp_path / "schemas")
    path = schemas / f"{name}.schema.json"
    doc = load(path)
    model_providers(doc, name).remove("GEMINI")
    path.write_text(json.dumps(doc), encoding="utf-8")
    monkeypatch.setenv("TV3_SCHEMA_DIR", str(schemas))
    with pytest.raises(ValueError, match="GEMINI_SCHEMA_REQUIRED"):
        create_app()



def test_gemini_low_risk_skips_viva(local, gemini_worker):
    local[1]["snapshot"]["similarity_evidence"].update(
        risk_level="low", matched_lines=[], max_similarity="0.00")
    response, hosts = gemini_worker("ok")
    assert response.status_code == 200
    assert response.json()["data"]["assessment"]["viva_questions"] == []
    assert hosts.count("generativelanguage.googleapis.com") == 2


@pytest.mark.parametrize("change", ["cost", "mock", "model"])
def test_gemini_rejects_wrong_reservation_or_profile(local, gemini_worker, change):
    request = local[1]
    snap = request["snapshot"]
    if change == "cost":
        request["budget_reservation"]["granted"]["cost_micro_usd"] = "1"
    elif change == "model":
        snap["model_profile"]["model_id"] = "another-model"
    else:
        snap["model_profile"]["provider"] = "MOCK"
    snap["profile_sha256"] = digest(snap["model_profile"])
    request["binding"]["profile_sha256"] = snap["profile_sha256"]
    response, hosts = gemini_worker("ok")
    assert response.status_code == 422 and not hosts


@pytest.mark.parametrize("key", ["GEMINI_API_KEY", "GEMINI_VERIFY_TOKEN", "GEMINI_PROJECT_NUMBER",
                                 "GEMINI_KEY_ID", "AI_HARNESS_SYNTHETIC_SHA256"])
def test_gemini_missing_config_fails_closed(gemini_worker, monkeypatch, key):
    monkeypatch.delenv(key)
    with pytest.raises(ValueError, match="GEMINI_DEMO_CONFIG_REQUIRED"):
        Settings.from_env()


def test_gemini_no_mixed_configuration(gemini_worker, monkeypatch):
    config = Settings.from_env()
    assert "synthetic-key" not in repr(config.gemini)
    assert "synthetic-token" not in repr(config.gemini)
    monkeypatch.setenv("AI_HARNESS_MOCK_SCRIPT", "unused.json")
    with pytest.raises(ValueError, match="REMOVE_MOCK_SETTINGS"):
        Settings.from_env()
