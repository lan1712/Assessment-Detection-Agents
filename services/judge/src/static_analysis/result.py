"""Result normalization for static analysis PoC."""

SCHEMA_VERSION = "tv1-03-poc-1"

METRIC_KEYS = {
    "loc",
    "function_count",
    "max_loop_depth",
}


def technical_error(language: str, code: str) -> dict:
    """Build a normalized technical error result."""
    return {
        "schema_version": SCHEMA_VERSION,
        "language": language,
        "status": "TECHNICAL_ERROR",
        "metrics": None,
        "diagnostics": [],
        "diagnostics_truncated": False,
        "error_code": code,
    }


def is_nonnegative_int(value) -> bool:
    return type(value) is int and value >= 0


def normalize_result(result, language: str) -> dict:
    """Validate and normalize a worker result."""
    invalid = technical_error(
        language, "INVALID_WORKER_RESPONSE"
    )

    if not isinstance(result, dict):
        return invalid

    status = result.get("status")

    if status == "TECHNICAL_ERROR":
        code = result.get("error_code")

        if not isinstance(code, str) or not code:
            return invalid

        if "metrics" not in result or result["metrics"] is not None:
            return invalid

        return technical_error(language, code)

    if status not in ("OK", "PARTIAL"):
        return invalid

    if result.get("language") != language:
        return invalid

    metrics = result.get("metrics")
    diagnostics = result.get("diagnostics")
    truncated = result.get("diagnostics_truncated")

    if not isinstance(metrics, dict):
        return invalid

    if set(metrics) != METRIC_KEYS:
        return invalid

    if not is_nonnegative_int(metrics["loc"]):
        return invalid

    if not isinstance(diagnostics, list):
        return invalid

    if len(diagnostics) > 100:
        return invalid

    if type(truncated) is not bool:
        return invalid

    if truncated and len(diagnostics) != 100:
        return invalid

    for item in diagnostics:
        if not isinstance(item, dict):
            return invalid

        if item.get("kind") not in ("MISSING", "SYNTAX_ERROR"):
            return invalid

        if not isinstance(item.get("node_type"), str):
            return invalid

        for key in ("line", "column"):
            if not is_nonnegative_int(item.get(key)):
                return invalid
            if item[key] == 0:
                return invalid

    if status == "OK":
        if not all(is_nonnegative_int(v) for v in metrics.values()):
            return invalid

        if diagnostics or truncated:
            return invalid

    if status == "PARTIAL":
        if metrics["function_count"] is not None:
            return invalid

        if metrics["max_loop_depth"] is not None:
            return invalid

        if not diagnostics:
            return invalid

    return {
        "schema_version": SCHEMA_VERSION,
        "language": language,
        "status": status,
        "metrics": metrics,
        "diagnostics": diagnostics,
        "diagnostics_truncated": truncated,
        "error_code": None,
    }
