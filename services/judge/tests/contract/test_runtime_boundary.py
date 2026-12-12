"""Runtime contract boundary tests for local synthetic integration."""

import json
import os

from pathlib import Path
from zipfile import ZipFile

import pytest

if os.environ.get("RUN_RC1_INTEGRATION") != "1":
    pytest.skip(
        "Private RC1 integration tests are opt-in",
        allow_module_level=True,
    )


from api import boundary
from api.contract import RC1Contract, ContractValidationError


FIXTURE_DIR = (
    Path(__file__).resolve().parent / "fixtures/v1.1"
)


@pytest.fixture
def service():
    return boundary.LocalIntegration(
        RC1Contract(os.environ["JUDGE_RC1_SCHEMA"])
    )


def judge_request():
    return json.loads(
        (FIXTURE_DIR / "judge_request.json").read_text(
            encoding="utf-8-sig"
        )
    )


def static_request():
    with ZipFile(os.environ["STATIC_RC1_FIXTURES"]) as bundle:
        source = bundle.read("sample.cpp").decode("utf-8")
        response = json.loads(
            bundle.read("static_response_cpp.json")
        )

    fields = (
        "schema_version",
        "job_id",
        "generation",
        "fencing_token",
        "submission_id",
        "source_sha256",
        "deployment_epoch",
    )

    request = {
        field: response["data"][field]
        for field in fields
    }

    request.update({
        "language": "cpp",
        "source_code": source,
    })

    return request


@pytest.mark.parametrize("verdict", ["AC", "WA", "CE"])
def test_valid_judge_boundary(service, verdict):
    response = service.judge(
        judge_request(),
        verdict=verdict,
    )

    assert response["success"] is True
    assert response["data"]["overall_verdict"] == verdict


def test_valid_static_boundary(service):
    response = service.static(static_request())

    assert response["success"] is True
    assert response["data"]["parse_status"] == "OK"


def test_invalid_judge_request_rejected(
    service, monkeypatch
):
    request = judge_request()
    del request["deployment_epoch"]

    def unexpected(*args, **kwargs):
        pytest.fail("Invalid request reached Judge")

    monkeypatch.setattr(
        boundary, "judge_mock", unexpected
    )

    with pytest.raises(ContractValidationError):
        service.judge(request, verdict="AC")


def test_invalid_static_request_rejected(
    service, monkeypatch
):
    request = static_request()
    request["generation"] = 0

    def unexpected(*args, **kwargs):
        pytest.fail("Invalid request reached Static")

    monkeypatch.setattr(
        boundary, "static_analyze", unexpected
    )

    with pytest.raises(ContractValidationError):
        service.static(request)


def test_invalid_judge_response_rejected(
    service, monkeypatch
):
    monkeypatch.setattr(
        boundary,
        "judge_mock",
        lambda *args, **kwargs: {
            "success": True,
            "data": {},
        },
    )

    with pytest.raises(boundary.ResponseContractError):
        service.judge(judge_request(), verdict="AC")


def test_invalid_static_response_rejected(
    service, monkeypatch
):
    monkeypatch.setattr(
        boundary,
        "static_analyze",
        lambda *args, **kwargs: {
            "success": True,
            "data": {},
        },
    )

    with pytest.raises(boundary.ResponseContractError):
        service.static(static_request())


@pytest.mark.parametrize(
    "field,value",
    [
        ("job_id", "00000000-0000-4000-8000-000000000001"),
        ("submission_id", "00000000-0000-4000-8000-000000000002"),
        ("generation", 999),
        ("fencing_token", "999999"),
        ("source_sha256", "f" * 64),
        ("deployment_epoch", "00000000-0000-4000-8000-000000000003"),
        ("test_set_hash", "f" * 64),
        ("resource_profile", "python-v1"),
    ],
)
def test_judge_response_identity_mismatch(
    service, monkeypatch, field, value
):
    request = judge_request()

    response = boundary.judge_mock(
        request, verdict="AC"
    )

    assert response["data"][field] != value

    response["data"][field] = value

    service._contract.validate(
        "JudgeResponse", response
    )

    monkeypatch.setattr(
        boundary,
        "judge_mock",
        lambda *args, **kwargs: response,
    )

    with pytest.raises(boundary.ResponseContractError):
        service.judge(request, verdict="AC")


@pytest.mark.parametrize(
    "field,value",
    [
        ("job_id", "00000000-0000-4000-8000-000000000001"),
        ("submission_id", "00000000-0000-4000-8000-000000000002"),
        ("generation", 999),
        ("fencing_token", "999999"),
        ("source_sha256", "f" * 64),
        ("deployment_epoch", "00000000-0000-4000-8000-000000000003"),
    ],
)
def test_static_response_identity_mismatch(
    service, monkeypatch, field, value
):
    request = static_request()

    response = boundary.static_analyze(request)

    assert response["data"][field] != value

    response["data"][field] = value

    service._contract.validate(
        "StaticResponse", response
    )

    monkeypatch.setattr(
        boundary,
        "static_analyze",
        lambda *args, **kwargs: response,
    )

    with pytest.raises(boundary.ResponseContractError):
        service.static(request)


def test_judge_response_wrong_total_tests(
    service, monkeypatch
):
    request = judge_request()

    response = boundary.judge_mock(
        request, verdict="AC"
    )

    response["data"]["total_tests"] += 1

    service._contract.validate(
        "JudgeResponse", response
    )

    monkeypatch.setattr(
        boundary,
        "judge_mock",
        lambda *args, **kwargs: response,
    )

    with pytest.raises(boundary.ResponseContractError):
        service.judge(request, verdict="AC")


def test_judge_response_wrong_test_id(
    service, monkeypatch
):
    request = judge_request()

    response = boundary.judge_mock(
        request, verdict="AC"
    )

    response["data"]["test_results"][0]["test_case_id"] = (
        "00000000-0000-4000-8000-000000000004"
    )

    service._contract.validate(
        "JudgeResponse", response
    )

    monkeypatch.setattr(
        boundary,
        "judge_mock",
        lambda *args, **kwargs: response,
    )

    with pytest.raises(boundary.ResponseContractError):
        service.judge(request, verdict="AC")


def test_judge_response_wrong_test_order(
    service, monkeypatch
):
    request = json.loads(
        (FIXTURE_DIR / "judge_request_multi.json").read_text(
            encoding="utf-8-sig"
        )
    )

    response = boundary.judge_mock(
        request, verdict="AC"
    )

    assert len(response["data"]["test_results"]) > 1

    response["data"]["test_results"].reverse()

    service._contract.validate(
        "JudgeResponse", response
    )

    monkeypatch.setattr(
        boundary,
        "judge_mock",
        lambda *args, **kwargs: response,
    )

    with pytest.raises(boundary.ResponseContractError):
        service.judge(request, verdict="AC")
