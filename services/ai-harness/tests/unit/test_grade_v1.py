import json
import os
from pathlib import Path

import httpx
import pytest

from src.assessment.grade_v1 import grade
from src.providers.gemini import GeminiProvider


@pytest.mark.parametrize("method,total,count", [("A", "8.00", 0), ("C", "7.50", 2)])
def test_offline_cli(monkeypatch, capsys, method, total, count):
    from src.assessment.grade_v1 import main
    if not os.getenv("TV3_SCHEMA_DIR"):
        pytest.skip("Set TV3_SCHEMA_DIR")
    monkeypatch.setattr("sys.argv", ["grade_v1", os.environ["TV3_SCHEMA_DIR"], "--method", method])
    main()
    result = json.loads(capsys.readouterr().out)
    assert result["source_mode"] == "MOCK"
    assert result["output"]["total_score"] == total
    assert len(result["output"]["viva_questions"]) == count


FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "scoring"


@pytest.mark.parametrize("case", ["valid", "total", "json", "blocked", "http", "timeout",
                                  "empty", "multiple", "auth", "redirect", "duplicate"])
def test_grade(case):
    schemas = os.getenv("TV3_SCHEMA_DIR")
    if not schemas:
        pytest.skip("Set TV3_SCHEMA_DIR to the private schema directory")
    evidence = json.loads((FIXTURES / "input.json").read_text())
    candidate = json.loads((FIXTURES / "scripts.json").read_text())["A"][0]["candidate"]
    calls = []

    def respond(request):
        calls.append(request)
        assert str(request.url) == "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent"
        assert request.headers["x-goog-api-key"] == "test-only"
        body = json.loads(request.content)
        prompt = json.loads(body["contents"][0]["parts"][0]["text"])
        assert prompt["method"] == "A"
        assert "instructions" not in prompt
        assert "source-only" in body["systemInstruction"]["parts"][0]["text"]
        assert "test-only" not in str(request.url) + str(body)
        assert set(prompt["data"]) == {"problem", "source", "rubric"}
        assert body["generationConfig"]["responseMimeType"] == "application/json"
        if case == "timeout":
            raise httpx.ReadTimeout("timeout", request=request)
        if case in ("http", "auth", "redirect"):
            return httpx.Response({"http": 429, "auth": 403, "redirect": 307}[case],
                                  headers={"location": "https://example.invalid/"})
        if case in ("empty", "multiple"):
            return httpx.Response(200, json={"candidates": [] if case == "empty" else [{}, {}]})
        if case == "total":
            candidate["total_score"] = "1.00"
        part = {"text": "{" if case == "json" else json.dumps(candidate)}
        if case == "duplicate":
            part["text"] = '{"total_score":"0.00",' + part["text"][1:]
        return httpx.Response(200, json={"candidates": [{
            "finishReason": "SAFETY" if case == "blocked" else "STOP", "content": {"parts": [part]}
        }]})

    args = (evidence, Path(schemas), httpx.MockTransport(respond))
    if case == "valid":
        assert grade(*args)[0]["total_score"] == "8.00"
    else:
        expected = {"total": "TOTAL_MISMATCH", "json": "INVALID_JSON", "blocked": "INCOMPLETE",
                    "http": "RATE_LIMIT", "timeout": "TIMEOUT", "auth": "AUTH_ERROR",
                    "redirect": "HTTP 307", "empty": "INVALID_RESPONSE", "multiple": "INVALID_RESPONSE",
                    "duplicate": "INVALID_JSON"}
        with pytest.raises(ValueError, match=expected[case]):
            grade(*args)
    assert len(calls) == 1


@pytest.mark.parametrize("high", [False, True])
def test_gemini_c_repair_and_viva(high):
    if not os.getenv("TV3_SCHEMA_DIR"):
        pytest.skip("Set TV3_SCHEMA_DIR")
    folder = Path(os.environ["TV3_SCHEMA_DIR"])
    evidence = json.loads((FIXTURES / "input.json").read_text())
    viva = json.loads((FIXTURES.parent / "viva/high_risk_sum.json").read_text())
    if high:
        evidence["similarity"] = viva["similarity"]
    style, feedback = json.loads((FIXTURES / "scripts.json").read_text())["C"]
    responses = [style["candidate"], {"feedback_for_student": "Solution: print(42)"},
                 feedback["candidate"], viva["questions"]]
    targets = []

    def respond(request):
        body = json.loads(request.content)
        assert request.url.path == "/v1beta/models/gemini-3.1-flash-lite:generateContent"
        prompt = json.loads(body["contents"][0]["parts"][0]["text"])
        targets.append(prompt["target"])
        schema = body["generationConfig"]["responseJsonSchema"]
        if len(targets) == 3:
            assert prompt["error"] == "FEEDBACK_UNSAFE"
        if len(targets) == 4:
            assert schema["type"] == "array" and schema["minItems"] == 2
            assert "data" not in prompt and "matched_source" in prompt
            assert "def add" not in str(prompt)
        else:
            assert len(prompt["tool_results"]) == 3
            assert "test_case_id" not in str(prompt)
            if len(targets) == 1:
                assert "INSUFFICIENT_EVIDENCE" in str(schema)
        parts = [{"thought": True, "text": "ignore"}, {"text": json.dumps(responses.pop(0))}]
        return httpx.Response(200, json={"candidates": [{"finishReason": "STOP", "content": {"parts": parts}}]})

    output, repairs = grade(evidence, folder, httpx.MockTransport(respond), method="C")
    assert targets == ["style", "feedback", "feedback"] + (["viva"] if high else [])
    assert output["total_score"] == "7.50" and repairs == 1
    assert output["viva_questions"] == (viva["questions"] if high else [])


def test_live_client_rejected_before_dispatch():
    with pytest.raises(ValueError, match="LIVE_DISABLED"):
        grade({}, Path("."), None)


@pytest.mark.parametrize("model,key", [("models/x", "test"), ("x?key=y", "test"), ("x", " ")])
def test_reject_bad_provider_config(model, key):
    with pytest.raises(ValueError, match="INVALID_GEMINI_CONFIG"):
        GeminiProvider(None, model, key)


def test_missing_evidence_stops_without_scoring():
    if not os.getenv("TV3_SCHEMA_DIR"):
        pytest.skip("Set TV3_SCHEMA_DIR")
    inputs = json.loads((FIXTURES / "input.json").read_text())
    calls = []

    def respond(request):
        calls.append(request)
        row = {"status": "INSUFFICIENT_EVIDENCE", "criterion_key": "style", "reasoning": "No data."}
        return httpx.Response(200, json={"candidates": [{"finishReason": "STOP",
                              "content": {"parts": [{"text": json.dumps(row)}]}}]})

    with pytest.raises(ValueError, match="INSUFFICIENT_EVIDENCE"):
        grade(inputs, Path(os.environ["TV3_SCHEMA_DIR"]), httpx.MockTransport(respond), method="C")
    assert len(calls) == 1
