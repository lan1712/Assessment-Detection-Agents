"""Synthetic local integration for W23-TV1-04.

Mock Judge only. No compilation, source execution,
native sandbox or host fallback.
"""

import hashlib
import hmac
import re

from importlib.metadata import version
from typing import Any
from uuid import UUID

from mocks.mock_judge import (
    validate_request,
    create_ac_response,
    create_wa_response,
    create_ce_response,
)

from static_analysis.runner import analyze_bounded


MAX_SOURCE_BYTES = 256 * 1024


class RequestValidationError(ValueError):
    """The request failed local semantic validation."""


def _validate_source(request: dict[str, Any]) -> None:
    """Validate source bytes and SHA-256 digest."""

    source = request["source_code"]

    if not isinstance(source, str):
        raise RequestValidationError("Source must be a string")

    try:
        source_bytes = source.encode("utf-8")
    except UnicodeEncodeError:
        raise RequestValidationError("Invalid UTF-8 source") from None

    if len(source_bytes) > MAX_SOURCE_BYTES:
        raise RequestValidationError("Source exceeds byte limit")

    digest = request["source_sha256"]

    if (
        not isinstance(digest, str)
        or re.fullmatch(r"[a-f0-9]{64}", digest) is None
    ):
        raise RequestValidationError("Invalid source hash")

    actual_digest = hashlib.sha256(
        source_bytes
    ).hexdigest()

    if not hmac.compare_digest(actual_digest, digest):
        raise RequestValidationError("Source hash mismatch")


def judge_mock(
    request: dict[str, Any],
    *,
    verdict: str,
) -> dict[str, Any]:
    """Return a synthetic Judge response for local testing."""

    handlers = {
        "AC": create_ac_response,
        "WA": create_wa_response,
        "CE": create_ce_response,
    }

    if not isinstance(verdict, str) or verdict not in handlers:
        raise ValueError("Unsupported mock verdict")

    if not isinstance(request, dict):
        raise RequestValidationError("Request must be an object")

    try:
        validate_request(request)
    except ValueError:
        raise RequestValidationError(
            "Invalid Judge request"
        ) from None

    _validate_source(request)

    return handlers[verdict](request)


# Static integration: synthetic local PoC only.



STATIC_IDENTITY_FIELDS = (
    "schema_version",
    "job_id",
    "generation",
    "fencing_token",
    "submission_id",
    "source_sha256",
    "deployment_epoch",
)

STATIC_REQUEST_FIELDS = frozenset(
    STATIC_IDENTITY_FIELDS + (
        "language",
        "source_code",
    )
)


class JudgeTechnicalError(RuntimeError):
    """Judge is unavailable without accepted evidence."""

    def __init__(self, message, *, retryable=False):
        super().__init__(message)
        self.retryable = retryable is True


class StaticTechnicalError(RuntimeError):
    """Static analysis failed without accepted evidence."""


def _validate_static_request(
    request: dict[str, Any],
) -> None:
    """Validate the local Static request."""

    if not isinstance(request, dict):
        raise RequestValidationError("Request must be an object")

    if set(request) != STATIC_REQUEST_FIELDS:
        raise RequestValidationError("Invalid Static request fields")

    if request["schema_version"] != "1.1":
        raise RequestValidationError("Unsupported schema version")

    for field in (
        "job_id",
        "submission_id",
        "deployment_epoch",
    ):
        value = request[field]

        if not isinstance(value, str):
            raise RequestValidationError("Invalid UUID field: " + field)

        try:
            parsed = UUID(value)
        except ValueError:
            raise RequestValidationError(
                "Invalid UUID field: " + field
            ) from None

        if str(parsed) != value.lower():
            raise RequestValidationError("Invalid UUID field: " + field)

    generation = request["generation"]

    if type(generation) is not int or generation < 1:
        raise RequestValidationError("Invalid generation")

    token = request["fencing_token"]

    if (
        not isinstance(token, str)
        or re.fullmatch(r"[0-9]+", token) is None
    ):
        raise RequestValidationError("Invalid fencing token")

    language = request["language"]

    if language not in ("cpp", "python"):
        raise RequestValidationError("Unsupported language")

    _validate_source(request)


def static_analyze(
    request: dict[str, Any],
) -> dict[str, Any]:
    """Map bounded Static analysis to the local RC1 shape."""

    _validate_static_request(request)

    language = request["language"]

    result = analyze_bounded(
        request["source_code"],
        language,
    )

    if result["status"] not in ("OK", "PARTIAL"):
        raise StaticTechnicalError(
            "Static analysis unavailable"
        )

    if result["language"] != language:
        raise StaticTechnicalError(
            "Static analysis language mismatch"
        )

    diagnostics = []

    for item in result["diagnostics"]:
        diagnostics.append({
            "rule_id": item["kind"],
            "severity": "error",
            "line": item["line"],
            "column": item["column"],
            "message": (
                "Tree-sitter detected a syntax error."
            ),
        })

    grammar_package = {
        "cpp": "tree-sitter-cpp",
        "python": "tree-sitter-python",
    }[language]

    data = {
        field: request[field]
        for field in STATIC_IDENTITY_FIELDS
    }

    data.update({
        "parse_status": result["status"],
        "metrics": result["metrics"],
        "style_issues": [],
        "diagnostics": diagnostics,
        "style_issues_truncated": False,
        "diagnostics_truncated": (
            result["diagnostics_truncated"]
        ),
        "analysis_version": result["schema_version"],
        "grammar_version": version(grammar_package),
    })

    return {
        "success": True,
        "data": data,
    }
