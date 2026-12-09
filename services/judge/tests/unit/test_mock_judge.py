import json
from pathlib import Path

import pytest

from mocks.mock_judge import (
    validate_request,
    create_ac_response,
    create_wa_response,
    create_ce_response,
    create_technical_error,
)


FIXTURE_PATH = (
    Path(__file__).parents[1]
    / "contract"
    / "fixtures"
    / "v1.1"
    / "judge_request.json"
)


def load_request():
    with FIXTURE_PATH.open(encoding="utf-8") as file:
        return json.load(file)


def test_validate_request_accepts_valid_request():
    request = load_request()

    validate_request(request)

def test_validate_request_rejects_missing_language():
    request = load_request()
    request.pop("language")

    with pytest.raises(ValueError, match="Missing request fields"):
        validate_request(request)

def test_validate_request_rejects_missing_test_input():
    request = load_request()
    request["test_cases"][0].pop("input")

    with pytest.raises(ValueError, match="missing input"):
        validate_request(request)

def test_validate_request_rejects_missing_expected_output():
    request = load_request()
    request["test_cases"][0].pop("expected_output")

    with pytest.raises(ValueError, match="missing expected_output"):
        validate_request(request)

def test_validate_request_rejects_empty_test_cases():
    request = load_request()
    request["test_cases"] = []

    with pytest.raises(ValueError, match="1 to 30"):
        validate_request(request)

def test_validate_request_rejects_more_than_30_test_cases():
    request = load_request()
    original_test_case = request["test_cases"][0]

    request["test_cases"] = [
        dict(original_test_case) for _ in range(31)
    ]

    with pytest.raises(ValueError, match="1 to 30"):
        validate_request(request)

def test_validate_request_rejects_unsupported_schema_version():
    request = load_request()
    request["schema_version"] = "2.0"

    with pytest.raises(ValueError, match="Unsupported schema_version"):
        validate_request(request)

def test_validate_request_rejects_invalid_weight():
    request = load_request()
    request["test_cases"][0]["weight"] = "2.00"

    with pytest.raises(ValueError, match="invalid weight"):
        validate_request(request)

def test_validate_request_rejects_non_object_test_case():
    request = load_request()
    request["test_cases"] = ["invalid-test-case"]

    with pytest.raises(ValueError, match="must be an object"):
        validate_request(request)

def test_create_ac_response_matches_fixture():
    request = load_request()

    fixture_path = FIXTURE_PATH.parent / "judge_response_ac.json"

    with fixture_path.open(encoding="utf-8") as file:
        expected = json.load(file)

    actual = create_ac_response(request)

    assert actual == expected

def test_create_wa_response_matches_fixture():
    request = load_request()

    fixture_path = FIXTURE_PATH.parent / "judge_response_wa.json"

    with fixture_path.open(encoding="utf-8") as file:
        expected = json.load(file)

    actual = create_wa_response(request)

    assert actual == expected

def test_create_ce_response_matches_fixture():
    request = load_request()

    fixture_path = FIXTURE_PATH.parent / "judge_response_ce.json"

    with fixture_path.open(encoding="utf-8") as file:
        expected = json.load(file)

    actual = create_ce_response(request)

    assert actual == expected

def test_create_technical_error_matches_fixture():
    fixture_path = FIXTURE_PATH.parent / "technical_error.json"

    with fixture_path.open(encoding="utf-8") as file:
        expected = json.load(file)

    status_code, actual = create_technical_error(
        expected["request_id"]
    )

    assert status_code == 503
    assert actual == expected

def test_create_technical_error_rejects_empty_request_id():
    with pytest.raises(ValueError, match="request_id must be a non-empty string"):
        create_technical_error("")


def test_validate_request_rejects_invalid_language():
    request = load_request()
    request["language"] = "java"

    with pytest.raises(ValueError, match="language"):
        validate_request(request)


def test_validate_request_rejects_invalid_source_hash():
    request = load_request()
    request["source_sha256"] = "invalid-hash"

    with pytest.raises(ValueError, match="source_sha256"):
        validate_request(request)


def test_validate_request_rejects_invalid_test_set_hash():
    request = load_request()
    request["test_set_hash"] = "ABC123"

    with pytest.raises(ValueError, match="test_set_hash"):
        validate_request(request)


def test_validate_request_rejects_invalid_job_id():
    request = load_request()
    request["job_id"] = "not-a-uuid"

    with pytest.raises(ValueError, match="job_id"):
        validate_request(request)


def test_validate_request_rejects_duplicate_test_case_id():
    request = load_request()
    duplicate = dict(request["test_cases"][0])
    request["test_cases"].append(duplicate)

    with pytest.raises(ValueError, match="duplicated"):
        validate_request(request)


def test_validate_request_rejects_invalid_resource_profile():
    request = load_request()
    request["resource_profile"] = "unknown-v1"

    with pytest.raises(ValueError, match="resource_profile"):
        validate_request(request)


def test_validate_request_rejects_mismatched_resource_profile():
    request = load_request()
    request["language"] = "python"
    request["resource_profile"] = "cpp-v1"

    with pytest.raises(ValueError, match="does not match language"):
        validate_request(request)


def test_validate_request_rejects_invalid_fencing_token():
    request = load_request()
    request["fencing_token"] = "abc123"

    with pytest.raises(ValueError, match="fencing_token"):
        validate_request(request)
