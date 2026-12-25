"""Bounded, process-local RUN_CODE review state. No persistence or host fallback."""
import hashlib
import json
from copy import deepcopy
from threading import Lock
from uuid import UUID

from execution.verdict import JudgeTechnicalError


def canonical_run_id(value):
    if type(value) is not str:
        raise ValueError("Invalid run ID")
    if str(UUID(value)) != value:
        raise ValueError("Invalid run ID")
    return value


def validate_run_code(payload):
    if type(payload) is not dict or set(payload) != {
        "run_id", "mode", "language", "source_code", "input"
    }:
        raise ValueError("Invalid run fields")
    canonical_run_id(payload["run_id"])
    if payload["mode"] != "RUN_CODE" or payload["language"] not in ("cpp", "python"):
        raise ValueError("Unsupported run")
    for field, limit in (("source_code", 256 * 1024), ("input", 64 * 1024)):
        value = payload[field]
        if type(value) is not str or len(value.encode("utf-8")) > limit:
            raise ValueError("Invalid run text")
    if not payload["source_code"].strip():
        raise ValueError("Empty source")
    return dict(payload)


def validate_run_test(payload):
    """Validate the Worker-provided public case set; never fetch test data."""
    if type(payload) is not dict or set(payload) != {
        "run_id", "mode", "language", "source_code", "test_cases"
    }:
        raise ValueError("Invalid run fields")
    canonical_run_id(payload["run_id"])
    if payload["mode"] != "RUN_TEST" or payload["language"] not in ("cpp", "python"):
        raise ValueError("Unsupported run")
    from sandbox.resource_profiles import get_resource_profile
    profile = get_resource_profile(payload["language"], payload["language"] + "-v1")
    source = payload["source_code"]
    if type(source) is not str or not source.strip() or len(source.encode("utf-8")) > profile.source_bytes:
        raise ValueError("Invalid source")
    cases = payload["test_cases"]
    if type(cases) is not list or not 1 <= len(cases) <= profile.max_test_cases:
        raise ValueError("Invalid case count")
    seen = set()
    validated = []
    for case in cases:
        if type(case) is not dict or set(case) != {
            "test_case_id", "input", "expected_output"
        }:
            raise ValueError("Invalid public case fields")
        case_id = canonical_run_id(case["test_case_id"])
        if case_id in seen:
            raise ValueError("Duplicate case ID")
        seen.add(case_id)
        for field in ("input", "expected_output"):
            value = case[field]
            if type(value) is not str or len(value.encode("utf-8")) > 65536:
                raise ValueError("Invalid case text")
        validated.append(dict(case))
    return {**payload, "test_cases": validated}


def _valid_test_result(result, request):
    if set(result) != {"status", "passed", "total", "test_results"}:
        return False
    cases = request["test_cases"]
    items = result["test_results"]
    if (
        result["status"] != "DONE"
        or type(result["total"]) is not int
        or result["total"] != len(cases)
        or type(result["passed"]) is not int
        or type(items) is not list
        or len(items) != len(cases)
    ):
        return False
    passed = 0
    for item, case in zip(items, cases):
        if (
            type(item) is not dict
            or set(item) != {"test_case_id", "verdict"}
            or item["test_case_id"] != case["test_case_id"]
            or item["verdict"] not in ("AC", "WA")
        ):
            return False
        passed += item["verdict"] == "AC"
    return passed == result["passed"]


class RunStore:
    """One process only. Full capacity rejects new IDs; never evicts silently."""
    def __init__(self, *, runner, readiness_check, capacity=64):
        if not callable(getattr(runner, "run_code", None)) or not callable(readiness_check):
            raise ValueError("Explicit interactive runner required")
        if type(capacity) is not int or not 1 <= capacity <= 64:
            raise ValueError("Invalid capacity")
        self._runner = runner
        self._readiness = readiness_check
        self._capacity = capacity
        self._lock = Lock()
        self._entries = {}

    def submit(self, payload):
        request = (
            validate_run_test(payload)
            if type(payload) is dict and payload.get("mode") == "RUN_TEST"
            else validate_run_code(payload)
        )
        run_id = request["run_id"]
        identity = {"run_id": run_id, "mode": request["mode"]}
        digest = hashlib.sha256(json.dumps(
            request, sort_keys=True, separators=(",", ":"), ensure_ascii=True
        ).encode("ascii")).digest()
        with self._lock:
            previous = self._entries.get(run_id)
            if previous is not None:
                old_digest, status, result = previous
                if old_digest != digest:
                    return 409, {"error_code": "RUN_ID_CONFLICT"}
                return status, deepcopy(result)
            if len(self._entries) >= self._capacity:
                return 503, {"error_code": "JUDGE_UNAVAILABLE"}
            self._entries[run_id] = (
                digest, 202, {**identity, "status": "PROCESSING"}
            )

        # Only the reserving caller can invoke the sandbox. Never retry a
        # possibly executed request, even when result/cleanup is unavailable.
        try:
            method = (
                self._runner.run_test if request["mode"] == "RUN_TEST"
                else self._runner.run_code
            )
            result = method(request, readiness_check=self._readiness)
            if type(result) is not dict:
                raise JudgeTechnicalError("Invalid run result")
            if (
                request["mode"] == "RUN_CODE"
                and set(result) == {"status", "output"}
                and result["status"] == "DONE"
                and type(result["output"]) is str
                and len(result["output"].encode("utf-8")) <= 65536
            ):
                status, body = 200, {**identity, **result}
            elif request["mode"] == "RUN_TEST" and _valid_test_result(result, request):
                status, body = 200, {**identity, **result}
            elif (
                set(result) == {"status", "error_code"}
                and result["status"] == "FAILED"
                and result["error_code"] in (
                    "COMPILE_ERROR", "RUNTIME_ERROR", "TIME_LIMIT", "RESOURCE_LIMIT"
                )
            ):
                status, body = 200, {**identity, **result}
            else:
                raise JudgeTechnicalError("Invalid run result")
        except Exception:
            status, body = 503, {"error_code": "JUDGE_UNAVAILABLE"}

        with self._lock:
            self._entries[run_id] = (digest, status, deepcopy(body))
        return status, deepcopy(body)

    def get(self, run_id):
        canonical_run_id(run_id)
        with self._lock:
            entry = self._entries.get(run_id)
            if entry is None:
                return 404, {"error_code": "RUN_NOT_FOUND"}
            _, status, result = entry
            return (200 if status == 202 else status), deepcopy(result)
