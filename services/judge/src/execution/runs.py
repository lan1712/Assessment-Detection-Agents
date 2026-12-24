"""Bounded, process-local RUN_CODE review state. No persistence or host fallback."""
import hashlib
import json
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
        request = validate_run_code(payload)
        run_id = request["run_id"]
        identity = {"run_id": run_id, "mode": "RUN_CODE"}
        digest = hashlib.sha256(json.dumps(
            request, sort_keys=True, separators=(",", ":"), ensure_ascii=True
        ).encode("ascii")).digest()
        with self._lock:
            previous = self._entries.get(run_id)
            if previous is not None:
                old_digest, status, result = previous
                if old_digest != digest:
                    return 409, {"error_code": "RUN_ID_CONFLICT"}
                return status, dict(result)
            if len(self._entries) >= self._capacity:
                return 503, {"error_code": "JUDGE_UNAVAILABLE"}
            self._entries[run_id] = (
                digest, 202, {**identity, "status": "PROCESSING"}
            )

        # Only the reserving caller can invoke the sandbox. Never retry a
        # possibly executed request, even when result/cleanup is unavailable.
        try:
            result = self._runner.run_code(request, readiness_check=self._readiness)
            if type(result) is not dict:
                raise JudgeTechnicalError("Invalid run result")
            if (
                set(result) == {"status", "output"}
                and result["status"] == "DONE"
                and type(result["output"]) is str
                and len(result["output"].encode("utf-8")) <= 65536
            ):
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
            self._entries[run_id] = (digest, status, body)
        return status, dict(body)

    def get(self, run_id):
        canonical_run_id(run_id)
        with self._lock:
            entry = self._entries.get(run_id)
            if entry is None:
                return 404, {"error_code": "RUN_NOT_FOUND"}
            _, status, result = entry
            return (200 if status == 202 else status), dict(result)
