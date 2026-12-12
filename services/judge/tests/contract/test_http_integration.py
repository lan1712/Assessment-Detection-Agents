"""Opt-in HTTP integration tests for the private RC1 contract."""

import asyncio
import json
import os
from pathlib import Path
from secrets import token_hex
from zipfile import ZipFile

import pytest


if (
    os.environ.get("RUN_RC1_INTEGRATION") != "1"
    or os.environ.get("RUN_HTTP_INTEGRATION") != "1"
):
    pytest.skip(
        "Private RC1 HTTP integration tests are opt-in",
        allow_module_level=True,
    )


import httpx

from api.contract import RC1Contract
from api.http_app import create_app


FIXTURES = Path(__file__).parent / "fixtures" / "v1.1"

JUDGE_URL = "/internal/v1/judge"
STATIC_URL = "/internal/v1/static"

IDENTITY_FIELDS = (
    "schema_version",
    "job_id",
    "generation",
    "fencing_token",
    "submission_id",
    "source_sha256",
    "deployment_epoch",
)


@pytest.fixture(scope="module")
def contract():
    return RC1Contract(os.environ["JUDGE_RC1_SCHEMA"])


@pytest.fixture
def api_key():
    return token_hex(32)


@pytest.fixture
def app(contract, api_key):
    return create_app(
        contract=contract,
        api_key=api_key,
        mock_verdict="AC",
    )


def send(app, method, path, **kwargs):
    async def run():
        transport = httpx.ASGITransport(app=app)

        async with httpx.AsyncClient(
            transport=transport,
            base_url="http://testserver",
            trust_env=False,
        ) as client:
            return await client.request(
                method,
                path,
                **kwargs,
            )

    return asyncio.run(run())


def judge_request():
    return json.loads(
        (FIXTURES / "judge_request.json").read_text(
            encoding="utf-8-sig"
        )
    )


def static_request():
    with ZipFile(os.environ["STATIC_RC1_FIXTURES"]) as archive:
        source = archive.read("sample.cpp").decode("utf-8")
        expected = json.loads(
            archive.read("static_response_cpp.json")
            .decode("utf-8-sig")
        )

    request = {
        field: expected["data"][field]
        for field in IDENTITY_FIELDS
    }

    request["language"] = "cpp"
    request["source_code"] = source

    return request


def auth(api_key):
    return {"X-Internal-API-Key": api_key}


def assert_error(contract, response, status):
    assert response.status_code == status

    payload = response.json()

    contract.validate("Error", payload)

    assert payload["success"] is False
    assert "data" not in payload
    assert payload["request_id"]


def test_http_judge_ac(app, api_key, contract):
    request = judge_request()

    response = send(
        app,
        "POST",
        JUDGE_URL,
        headers=auth(api_key),
        json=request,
    )

    assert response.status_code == 200

    payload = response.json()

    contract.validate("JudgeResponse", payload)

    assert payload["success"] is True

    data = payload["data"]

    assert data["overall_verdict"] == "AC"

    for field in IDENTITY_FIELDS + (
        "test_set_hash",
        "resource_profile",
    ):
        assert data[field] == request[field]

    assert data["total_tests"] == len(
        request["test_cases"]
    )

    assert [
        result["test_case_id"]
        for result in data["test_results"]
    ] == [
        case["test_case_id"]
        for case in request["test_cases"]
    ]

    assert data["compiler_version"] == "not-run-mock"
    assert data["isolate_version"] == "not-run-mock"


def test_http_static_ok(app, api_key, contract):
    request = static_request()

    response = send(
        app,
        "POST",
        STATIC_URL,
        headers=auth(api_key),
        json=request,
    )

    assert response.status_code == 200

    payload = response.json()

    contract.validate("StaticResponse", payload)

    assert payload["success"] is True

    data = payload["data"]

    assert data["parse_status"] == "OK"

    for field in IDENTITY_FIELDS:
        assert data[field] == request[field]


@pytest.mark.parametrize(
    "path,status",
    [
        ("/health/live", "live"),
        ("/health/ready", "ready"),
    ],
)
def test_http_health(app, api_key, contract, path, status):
    response = send(
        app,
        "GET",
        path,
        headers=auth(api_key),
    )

    assert response.status_code == 200

    payload = response.json()

    contract.validate("Health", payload)

    assert payload["status"] == status


@pytest.mark.parametrize(
    "path,request_factory",
    [
        (JUDGE_URL, judge_request),
        (STATIC_URL, static_request),
    ],
)
@pytest.mark.parametrize("key_mode", ["missing", "wrong"])
def test_http_authentication(
    app,
    api_key,
    contract,
    path,
    request_factory,
    key_mode,
):
    headers = {}

    if key_mode == "wrong":
        headers = auth(api_key + "-wrong")

    response = send(
        app,
        "POST",
        path,
        headers=headers,
        json=request_factory(),
    )

    assert_error(contract, response, 401)


@pytest.mark.parametrize(
    "path,request_factory",
    [
        (JUDGE_URL, judge_request),
        (STATIC_URL, static_request),
    ],
)
def test_http_missing_identity(
    app,
    api_key,
    contract,
    path,
    request_factory,
):
    request = request_factory()

    del request["deployment_epoch"]

    response = send(
        app,
        "POST",
        path,
        headers=auth(api_key),
        json=request,
    )

    assert_error(contract, response, 422)


@pytest.mark.parametrize(
    "path,request_factory",
    [
        (JUDGE_URL, judge_request),
        (STATIC_URL, static_request),
    ],
)
def test_http_source_hash_mismatch(
    app,
    api_key,
    contract,
    path,
    request_factory,
):
    request = request_factory()

    request["source_code"] += "\n"

    response = send(
        app,
        "POST",
        path,
        headers=auth(api_key),
        json=request,
    )

    assert_error(contract, response, 422)


@pytest.mark.parametrize(
    "path",
    [JUDGE_URL, STATIC_URL],
)
def test_http_malformed_json(
    app,
    api_key,
    contract,
    path,
):
    headers = auth(api_key)
    headers["Content-Type"] = "application/json"

    response = send(
        app,
        "POST",
        path,
        headers=headers,
        content=b'{"invalid":',
    )

    assert_error(contract, response, 400)


@pytest.mark.parametrize("verdict", ["WA", "CE"])
def test_http_judge_other_verdicts(
    contract,
    api_key,
    verdict,
):
    application = create_app(
        contract=contract,
        api_key=api_key,
        mock_verdict=verdict,
    )

    request = judge_request()

    response = send(
        application,
        "POST",
        JUDGE_URL,
        headers=auth(api_key),
        json=request,
    )

    assert response.status_code == 200

    payload = response.json()

    contract.validate("JudgeResponse", payload)

    data = payload["data"]

    assert data["overall_verdict"] == verdict
    assert data["compiler_version"] == "not-run-mock"
    assert data["isolate_version"] == "not-run-mock"

    if verdict == "CE":
        for result in data["test_results"]:
            assert result["verdict"] == "NOT_RUN"
            assert result["runtime_ms"] is None
            assert result["memory_kib"] is None


@pytest.mark.parametrize(
    "language,source_name,response_name",
    [
        (
            "cpp",
            "invalid.cpp",
            "static_response_cpp_partial.json",
        ),
        (
            "python",
            "invalid.py",
            "static_response_python_partial.json",
        ),
    ],
)
def test_http_static_partial(
    app,
    api_key,
    contract,
    language,
    source_name,
    response_name,
):
    with ZipFile(
        os.environ["STATIC_RC1_FIXTURES"]
    ) as archive:
        source = archive.read(source_name).decode("utf-8")

        expected = json.loads(
            archive.read(response_name).decode("utf-8-sig")
        )

    request = {
        field: expected["data"][field]
        for field in IDENTITY_FIELDS
    }

    request["language"] = language
    request["source_code"] = source

    response = send(
        app,
        "POST",
        STATIC_URL,
        headers=auth(api_key),
        json=request,
    )

    assert response.status_code == 200

    payload = response.json()

    contract.validate("StaticResponse", payload)

    data = payload["data"]

    assert data["parse_status"] == "PARTIAL"
    assert data["metrics"] == expected["data"]["metrics"]
    assert data["diagnostics"]

    for field in IDENTITY_FIELDS:
        assert data[field] == request[field]


@pytest.mark.parametrize(
    "path",
    ["/health/live", "/health/ready"],
)
@pytest.mark.parametrize("key_mode", ["missing", "wrong"])
def test_http_health_authentication(
    app,
    api_key,
    contract,
    path,
    key_mode,
):
    headers = {}

    if key_mode == "wrong":
        headers = auth(api_key + "-wrong")

    response = send(
        app,
        "GET",
        path,
        headers=headers,
    )

    # Local PoC behavior; RC1 health 401 is unresolved.
    assert_error(contract, response, 401)


@pytest.mark.parametrize(
    "path",
    [JUDGE_URL, STATIC_URL],
)
def test_http_body_limit(
    app,
    api_key,
    contract,
    monkeypatch,
    path,
):
    from api import http_app

    monkeypatch.setattr(
        http_app,
        "MAX_BODY_BYTES",
        128,
    )

    headers = auth(api_key)
    headers["Content-Type"] = "application/json"

    response = send(
        app,
        "POST",
        path,
        headers=headers,
        content=b"x" * 129,
    )

    assert_error(contract, response, 413)


@pytest.mark.parametrize(
    "path",
    [JUDGE_URL, STATIC_URL],
)
def test_http_duplicate_json_fields(
    app,
    api_key,
    contract,
    path,
):
    headers = auth(api_key)
    headers["Content-Type"] = "application/json"

    response = send(
        app,
        "POST",
        path,
        headers=headers,
        content=b'{"generation":1,"generation":2}',
    )

    assert_error(contract, response, 400)


@pytest.mark.parametrize(
    "path",
    [JUDGE_URL, STATIC_URL],
)
def test_http_invalid_json_constant(
    app,
    api_key,
    contract,
    path,
):
    headers = auth(api_key)
    headers["Content-Type"] = "application/json"

    response = send(
        app,
        "POST",
        path,
        headers=headers,
        content=b'{"generation":NaN}',
    )

    assert_error(contract, response, 400)


@pytest.mark.parametrize(
    "path",
    [JUDGE_URL, STATIC_URL],
)
def test_http_authentication_before_validation(
    app,
    contract,
    path,
):
    response = send(
        app,
        "POST",
        path,
        headers={"Content-Type": "application/json"},
        content=b'{"invalid":',
    )

    assert_error(contract, response, 401)


@pytest.mark.parametrize(
    "path,operation,request_factory",
    [
        (JUDGE_URL, "judge", judge_request),
        (STATIC_URL, "static", static_request),
    ],
)
def test_http_invalid_service_response(
    app,
    api_key,
    contract,
    monkeypatch,
    path,
    operation,
    request_factory,
):
    from api.boundary import ResponseContractError

    marker = "SYNTHETIC_INTERNAL_DETAIL"

    def invalid_response(*args, **kwargs):
        raise ResponseContractError(marker)

    monkeypatch.setattr(
        app.state.integration,
        operation,
        invalid_response,
    )

    response = send(
        app,
        "POST",
        path,
        headers=auth(api_key),
        json=request_factory(),
    )

    assert_error(contract, response, 500)

    assert marker not in response.text
    assert api_key not in response.text


@pytest.mark.parametrize(
    "path,operation,request_factory",
    [
        (JUDGE_URL, "judge", judge_request),
        (STATIC_URL, "static", static_request),
    ],
)
def test_http_unexpected_internal_error(
    app,
    api_key,
    contract,
    monkeypatch,
    path,
    operation,
    request_factory,
):
    marker = "SYNTHETIC_UNEXPECTED_DETAIL"

    def unexpected_error(*args, **kwargs):
        raise RuntimeError(marker)

    monkeypatch.setattr(
        app.state.integration,
        operation,
        unexpected_error,
    )

    response = send(
        app,
        "POST",
        path,
        headers=auth(api_key),
        json=request_factory(),
    )

    assert_error(contract, response, 500)

    assert marker not in response.text
    assert api_key not in response.text


def test_http_static_technical_failure(
    app,
    api_key,
    contract,
    monkeypatch,
):
    from api.integration import StaticTechnicalError

    marker = "SYNTHETIC_STATIC_FAILURE"

    def technical_failure(*args, **kwargs):
        raise StaticTechnicalError(marker)

    monkeypatch.setattr(
        app.state.integration,
        "static",
        technical_failure,
    )

    response = send(
        app,
        "POST",
        STATIC_URL,
        headers=auth(api_key),
        json=static_request(),
    )

    assert_error(contract, response, 503)

    assert response.json()["error"]["retryable"] is True
    assert marker not in response.text
    assert api_key not in response.text


@pytest.mark.parametrize(
    "path,operation,request_factory",
    [
        (JUDGE_URL, "judge", judge_request),
        (STATIC_URL, "static", static_request),
    ],
)
def test_http_internal_value_error(
    app,
    api_key,
    contract,
    monkeypatch,
    path,
    operation,
    request_factory,
):
    marker = "SYNTHETIC_INTERNAL_VALUE_ERROR"

    def internal_failure(*args, **kwargs):
        raise ValueError(marker)

    monkeypatch.setattr(
        app.state.integration,
        operation,
        internal_failure,
    )

    response = send(
        app,
        "POST",
        path,
        headers=auth(api_key),
        json=request_factory(),
    )

    assert_error(contract, response, 500)

    assert response.json()["error"]["code"] == "INTERNAL_ERROR"
    assert marker not in response.text
    assert api_key not in response.text


def test_http_judge_technical_failure(
    app,
    api_key,
    contract,
    monkeypatch,
):
    from api.integration import JudgeTechnicalError

    marker = "SYNTHETIC_JUDGE_FAILURE"

    def technical_failure(*args, **kwargs):
        raise JudgeTechnicalError(marker)

    monkeypatch.setattr(
        app.state.integration,
        "judge",
        technical_failure,
    )

    response = send(
        app,
        "POST",
        JUDGE_URL,
        headers=auth(api_key),
        json=judge_request(),
    )

    assert_error(contract, response, 503)

    error = response.json()["error"]

    assert error["code"] == "JUDGE_UNAVAILABLE"
    assert error["retryable"] is True
    assert marker not in response.text
    assert api_key not in response.text
