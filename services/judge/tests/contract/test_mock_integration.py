"""Local synthetic integration tests for W23-TV1-04."""

import hashlib
import json
import os

from pathlib import Path

import pytest

if os.environ.get("RUN_RC1_INTEGRATION") != "1":
    pytest.skip(
        "Private RC1 integration tests are opt-in",
        allow_module_level=True,
    )


from api.integration import judge_mock


FIXTURE_DIR = Path(__file__).resolve().parent / "fixtures/v1.1"


def read_fixture(name):
    return json.loads(
        (FIXTURE_DIR / name).read_text(encoding="utf-8-sig")
    )


@pytest.fixture
def contract_validators():
    from jsonschema import Draft202012Validator, FormatChecker
    from referencing import Registry

    schema_path = os.environ.get("JUDGE_RC1_SCHEMA")

    if not schema_path:
        pytest.fail("JUDGE_RC1_SCHEMA is required")

    document = json.loads(
        Path(schema_path).read_text(encoding="utf-8-sig")
    )

    assert document["openapi"] == "3.1.0"
    assert document["info"]["version"] == "1.1-rc1"

    return {
        name: Draft202012Validator(
            {
                "components": document["components"],
                "$ref": "#/components/schemas/" + name,
            },
            format_checker=FormatChecker(),
            registry=Registry(),
        )
        for name in ("JudgeRequest", "JudgeResponse")
    }


@pytest.mark.parametrize(
    "fixture_name,verdict",
    [
        ("judge_request.json", "AC"),
        ("judge_request.json", "WA"),
        ("judge_request.json", "CE"),
        ("judge_request_multi.json", "AC"),
        ("judge_request_python.json", "AC"),
    ],
)
def test_judge_mock_response(
    fixture_name, verdict, contract_validators
):
    request = read_fixture(fixture_name)

    contract_validators["JudgeRequest"].validate(request)

    response = judge_mock(request, verdict=verdict)

    contract_validators["JudgeResponse"].validate(response)

    assert response["success"] is True

    data = response["data"]

    assert data["overall_verdict"] == verdict

    for field in (
        "schema_version",
        "job_id",
        "generation",
        "fencing_token",
        "submission_id",
        "source_sha256",
        "test_set_hash",
        "resource_profile",
        "deployment_epoch",
    ):
        assert data[field] == request[field]

    assert data["total_tests"] == len(request["test_cases"])

    assert [
        item["test_case_id"]
        for item in data["test_results"]
    ] == [
        item["test_case_id"]
        for item in request["test_cases"]
    ]

    assert data["judge_version"].startswith("mock-")
    assert data["compiler_version"] == "not-run-mock"
    assert data["isolate_version"] == "not-run-mock"


def test_judge_rejects_source_hash_mismatch():
    request = read_fixture("judge_request.json")

    request["source_code"] += "\n"

    assert hashlib.sha256(
        request["source_code"].encode("utf-8")
    ).hexdigest() != request["source_sha256"]

    with pytest.raises(ValueError):
        judge_mock(request, verdict="AC")


def test_judge_rejects_missing_epoch():
    request = read_fixture("judge_request.json")

    del request["deployment_epoch"]

    with pytest.raises(ValueError):
        judge_mock(request, verdict="AC")


def test_judge_rejects_invalid_language():
    request = read_fixture("judge_request.json")

    request["language"] = "unsupported"

    with pytest.raises(ValueError):
        judge_mock(request, verdict="AC")


def test_judge_rejects_unknown_mock_verdict():
    request = read_fixture("judge_request.json")

    with pytest.raises(ValueError):
        judge_mock(request, verdict="UNKNOWN")


def test_judge_technical_error_contract():
    from jsonschema import Draft202012Validator, FormatChecker
    from referencing import Registry
    from mocks.mock_judge import create_technical_error

    schema_path = os.environ.get("JUDGE_RC1_SCHEMA")

    if not schema_path:
        pytest.fail("JUDGE_RC1_SCHEMA is required")

    document = json.loads(
        Path(schema_path).read_text(encoding="utf-8-sig")
    )

    validator = Draft202012Validator(
        {
            "components": document["components"],
            "$ref": "#/components/schemas/Error",
        },
        format_checker=FormatChecker(),
        registry=Registry(),
    )

    request_id = "synthetic-w23-tv1-04-error"

    status, response = create_technical_error(request_id)

    validator.validate(response)

    assert status == 503
    assert response["success"] is False
    assert response["request_id"] == request_id
    assert response["error"]["code"] == "JUDGE_UNAVAILABLE"
    assert response["error"]["retryable"] is True
    assert "data" not in response


def test_judge_invalid_hash_never_reaches_mock(monkeypatch):
    from api import integration

    request = read_fixture("judge_request.json")
    request["source_code"] += "\n"

    def unexpected_handler(*args, **kwargs):
        pytest.fail("Invalid request reached Mock Judge")

    monkeypatch.setattr(
        integration,
        "create_ac_response",
        unexpected_handler,
    )

    with pytest.raises(ValueError):
        integration.judge_mock(request, verdict="AC")
