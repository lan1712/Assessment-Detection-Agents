import json
from pathlib import Path

FIXTURE_DIR = Path(__file__).parent / "fixtures" / "v1.1"


def load_fixture(filename):
    with (FIXTURE_DIR / filename).open(encoding="utf-8") as file:
        return json.load(file)


def test_judge_request_has_required_fields():
    request = load_fixture("judge_request.json")

    required_fields = {
        "schema_version",
        "job_id",
        "generation",
        "fencing_token",
        "submission_id",
        "source_sha256",
        "language",
        "source_code",
        "test_set_hash",
        "resource_profile",
        "test_cases",
        "deployment_epoch",
    }

    assert required_fields.issubset(request.keys())
    assert request["schema_version"] == "1.1"
    assert 1 <= len(request["test_cases"]) <= 30

def test_ac_response_has_valid_verdict():
    response = load_fixture("judge_response_ac.json")

    assert response["success"] is True

    data = response["data"]

    assert data["compilation_status"] == "SUCCESS"
    assert data["overall_verdict"] == "AC"
    assert data["total_tests"] == len(data["test_results"])
    assert data["passed_tests"] == data["total_tests"]

    for result in data["test_results"]:
        assert result["verdict"] == "AC"

def test_wa_response_has_valid_verdict():
    response = load_fixture("judge_response_wa.json")

    assert response["success"] is True

    data = response["data"]

    assert data["compilation_status"] == "SUCCESS"
    assert data["overall_verdict"] == "WA"
    assert data["total_tests"] == len(data["test_results"])
    assert data["passed_tests"] < data["total_tests"]

    assert any(
        result["verdict"] == "WA"
        for result in data["test_results"]
    )

def test_ce_response_has_valid_verdict():
    response = load_fixture("judge_response_ce.json")

    assert response["success"] is True

    data = response["data"]

    assert data["compilation_status"] == "CE"
    assert data["overall_verdict"] == "CE"
    assert data["passed_tests"] == 0

    for result in data["test_results"]:
        assert result["verdict"] == "NOT_RUN"
        assert result["runtime_ms"] is None
        assert result["wall_time_ms"] is None
        assert result["memory_kib"] is None

def test_technical_error_has_valid_structure():
    response = load_fixture("technical_error.json")

    assert response["success"] is False

    error = response["error"]

    assert error["code"] == "JUDGE_UNAVAILABLE"
    assert isinstance(error["message"], str)
    assert len(error["message"]) <= 512
    assert error["retryable"] is True

    assert isinstance(response["request_id"], str)
    assert response["request_id"]

def test_multi_response_has_correct_weight_calculation():
    request = load_fixture("judge_request_multi.json")
    response = load_fixture("judge_response_multi.json")

    assert response["success"] is True

    data = response["data"]

    assert data["overall_verdict"] == "WA"
    assert data["total_tests"] == 5
    assert data["passed_tests"] == 3
    assert data["passed_weight"] == "3.00"
    assert data["total_weight"] == "5.00"

    assert [
        result["verdict"] for result in data["test_results"]
    ] == ["AC", "AC", "AC", "WA", "WA"]

    assert [
        result["test_case_id"] for result in data["test_results"]
    ] == [
        case["test_case_id"] for case in request["test_cases"]
    ]


def test_python_request_and_response_are_valid():
    request = load_fixture("judge_request_python.json")
    response = load_fixture("judge_response_python_ac.json")

    assert request["language"] == "python"
    assert request["resource_profile"] == "python-v1"

    assert response["success"] is True

    data = response["data"]

    assert data["overall_verdict"] == "AC"
    assert data["resource_profile"] == "python-v1"
    assert data["total_tests"] == 1
    assert data["passed_tests"] == 1
    assert data["passed_weight"] == "1.00"
    assert data["total_weight"] == "1.00"
