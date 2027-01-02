"""Exact synthetic payload authorization, including run_id, across restart."""
import hashlib
import json
import re

from execution.runs import validate_run_code, validate_run_test


def fixture_digest(payload):
    validated = (validate_run_test(payload) if isinstance(payload, dict)
                 and payload.get("mode") == "RUN_TEST" else validate_run_code(payload))
    return hashlib.sha256(json.dumps(
        validated, sort_keys=True, separators=(",", ":"), ensure_ascii=True
    ).encode("ascii")).hexdigest()


class FixtureGate:
    def __init__(self, digests):
        if (type(digests) is not list or not 1 <= len(digests) <= 64
                or any(type(d) is not str or re.fullmatch(r"[0-9a-f]{64}", d) is None
                       for d in digests) or len(set(digests)) != len(digests)):
            raise ValueError("Invalid approved fixture digest manifest")
        self._approved = frozenset(digests)

    def __call__(self, payload):
        try:
            return fixture_digest(payload) in self._approved
        except (ValueError, TypeError, UnicodeError):
            return False
