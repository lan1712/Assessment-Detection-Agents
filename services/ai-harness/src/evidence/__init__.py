"""Select and validate pre-sanitized JSON inputs for the local evidence PoC."""

from copy import deepcopy
from math import isfinite
from typing import Any


_BASE_FIELDS = ("problem", "source", "rubric")
_STATIC_FIELDS = (*_BASE_FIELDS, "sandbox", "static")
_FIELDS_BY_METHOD = {
    "A": _BASE_FIELDS,
    "B": _STATIC_FIELDS,
    "C": (*_STATIC_FIELDS, "similarity"),
}

_FORBIDDEN_FIELDS = {
    "assignment_id", "submission_id", "student_id", "email", "pii",
    "ground_truth", "gt", "hidden_tests", "hidden_input", "hidden_output",
    "expected_output", "other_source", "counterpart_source", "report_url",
    "api_key", "secret", "password", "token", "viva_answers",
}
_FORBIDDEN_KEYS = {key.replace("_", "") for key in _FORBIDDEN_FIELDS}


def _validate_json(value: Any) -> None:
    if isinstance(value, dict):
        for key, child in value.items():
            if not isinstance(key, str):
                raise ValueError("evidence must contain only JSON values")
            normalized = "".join(char for char in key.casefold() if char.isalnum())
            if normalized in _FORBIDDEN_KEYS:
                raise ValueError("forbidden evidence field")
            _validate_json(child)
    elif isinstance(value, list):
        for item in value:
            _validate_json(item)
    elif value is not None and not isinstance(value, (str, bool, int, float)):
        raise ValueError("evidence must contain only JSON values")
    elif isinstance(value, float) and not isfinite(value):
        raise ValueError("evidence must contain only JSON values")


def build_evidence(method: str, inputs: dict[str, Any]) -> dict[str, Any]:
    """Return a detached projection of the evidence required by this method."""
    if not isinstance(method, str) or method not in _FIELDS_BY_METHOD:
        raise ValueError("method must be A, B or C")
    if not isinstance(inputs, dict):
        raise ValueError("evidence must be a JSON object")

    selected = {}
    for field in _FIELDS_BY_METHOD[method]:
        if field not in inputs:
            raise ValueError(f"missing evidence field: {field}")
        value = inputs[field]
        if field in ("problem", "source"):
            valid = isinstance(value, str) and bool(value.strip())
        else:
            valid = isinstance(value, dict) and bool(value)
        if not valid:
            raise ValueError(f"invalid evidence field: {field}")
        _validate_json(value)
        selected[field] = value

    return deepcopy(selected)
