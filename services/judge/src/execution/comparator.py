"""Deterministic output comparison."""


def _normalize_output(output: str) -> str:
    """Normalize CRLF and strip outer whitespace."""
    return output.replace("\r\n", "\n").strip()


def outputs_match(
    actual: str,
    expected: str,
    *,
    output_truncated: bool = False,
) -> bool:
    """Compare normalized outputs without accepting truncation."""
    if not isinstance(actual, str):
        raise TypeError("Actual output must be a string")

    if not isinstance(expected, str):
        raise TypeError("Expected output must be a string")

    if type(output_truncated) is not bool:
        raise TypeError("Output truncation flag must be a boolean")

    if output_truncated:
        return False

    return _normalize_output(actual) == _normalize_output(expected)
