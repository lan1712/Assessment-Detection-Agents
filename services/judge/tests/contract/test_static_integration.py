"""Synthetic Static integration tests for W23-TV1-04."""

import copy
import hashlib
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


from api.integration import static_analyze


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
def validators():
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
        for name in (
            "StaticRequest",
            "StaticResponse",
        )
    }


def load_pair(language, partial=False):
    zip_path = os.environ.get("STATIC_RC1_FIXTURES")

    if not zip_path:
        pytest.fail("STATIC_RC1_FIXTURES is required")

    extension = {
        "cpp": "cpp",
        "python": "py",
    }[language]

    source_name = "invalid" if partial else "sample"
    suffix = "_partial" if partial else ""

    with ZipFile(zip_path) as bundle:
        source = bundle.read(
            source_name + "." + extension
        ).decode("utf-8")

        expected = json.loads(bundle.read(
            "static_response_" + language
            + suffix + ".json"
        ))

    request = {
        field: expected["data"][field]
        for field in IDENTITY_FIELDS
    }

    request.update({
        "language": language,
        "source_code": source,
    })

    return request, expected


@pytest.mark.parametrize(
    "language,partial",
    [
        ("cpp", False),
        ("python", False),
        ("cpp", True),
        ("python", True),
    ],
)
def test_static_response(language, partial, validators):
    request, expected = load_pair(language, partial)

    validators["StaticRequest"].validate(request)

    response = static_analyze(request)

    validators["StaticResponse"].validate(response)

    assert response["success"] is True

    data = response["data"]
    expected_data = expected["data"]

    for field in IDENTITY_FIELDS:
        assert data[field] == request[field]

    assert data["parse_status"] == (
        "PARTIAL" if partial else "OK"
    )

    assert data["metrics"] == expected_data["metrics"]

    assert data["analysis_version"]
    assert data["grammar_version"]

    if partial:
        assert data["diagnostics"]
        assert data["metrics"]["function_count"] is None
        assert data["metrics"]["max_loop_depth"] is None

        for diagnostic in data["diagnostics"]:
            assert diagnostic["severity"] == "error"
            assert diagnostic["line"] >= 1
            assert diagnostic["column"] >= 1
    else:
        assert data["diagnostics"] == []
        assert data["diagnostics_truncated"] is False


def test_static_rejects_source_hash_mismatch():
    request, _ = load_pair("cpp")

    request["source_code"] += "\n"

    assert hashlib.sha256(
        request["source_code"].encode("utf-8")
    ).hexdigest() != request["source_sha256"]

    with pytest.raises(ValueError):
        static_analyze(request)


def test_static_rejects_missing_epoch():
    request, _ = load_pair("cpp")

    del request["deployment_epoch"]

    with pytest.raises(ValueError):
        static_analyze(request)


def test_static_rejects_invalid_language():
    request, _ = load_pair("python")

    request["language"] = "unsupported"

    with pytest.raises(ValueError):
        static_analyze(request)


def test_static_rejects_source_byte_limit():
    request, _ = load_pair("python")

    request["source_code"] = "\u00e9" * 131073

    request["source_sha256"] = hashlib.sha256(
        request["source_code"].encode("utf-8")
    ).hexdigest()

    with pytest.raises(ValueError):
        static_analyze(request)


@pytest.mark.parametrize(
    "field,value",
    [
        ("generation", True),
        ("generation", 0),
        ("fencing_token", 123),
        ("schema_version", "1.1-rc1"),
    ],
)
def test_static_rejects_invalid_identity(field, value):
    request, _ = load_pair("cpp")

    invalid = copy.deepcopy(request)
    invalid[field] = value

    with pytest.raises(ValueError):
        static_analyze(invalid)


def test_static_technical_failure_no_evidence(monkeypatch):
    from api import integration

    request, _ = load_pair("python")

    def failed_analyzer(source, language):
        return {
            "schema_version": "tv1-03-poc-1",
            "language": language,
            "status": "TECHNICAL_ERROR",
            "metrics": None,
            "diagnostics": [],
            "diagnostics_truncated": False,
            "error_code": "SYNTHETIC_FAILURE",
        }

    monkeypatch.setattr(
        integration,
        "analyze_bounded",
        failed_analyzer,
    )

    with pytest.raises(integration.StaticTechnicalError):
        integration.static_analyze(request)


def test_static_language_mismatch_no_evidence(monkeypatch):
    from api import integration

    request, _ = load_pair("cpp")

    def mismatched_analyzer(source, language):
        return {
            "schema_version": "tv1-03-poc-1",
            "language": "python",
            "status": "OK",
            "metrics": {
                "loc": 1,
                "function_count": 1,
                "max_loop_depth": 0,
            },
            "diagnostics": [],
            "diagnostics_truncated": False,
            "error_code": None,
        }

    monkeypatch.setattr(
        integration,
        "analyze_bounded",
        mismatched_analyzer,
    )

    with pytest.raises(integration.StaticTechnicalError):
        integration.static_analyze(request)


def test_static_invalid_request_never_reaches_analyzer(
    monkeypatch,
):
    from api import integration

    request, _ = load_pair("cpp")
    request["source_code"] += "\n"

    def unexpected_analyzer(*args, **kwargs):
        pytest.fail("Invalid request reached analyzer")

    monkeypatch.setattr(
        integration,
        "analyze_bounded",
        unexpected_analyzer,
    )

    with pytest.raises(ValueError):
        integration.static_analyze(request)
