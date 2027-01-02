"""Interactive run state; legacy bounded review mode stays the default."""
import hashlib
import json
from copy import deepcopy
from threading import Lock
from time import time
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
    """Legacy capacity is total IDs; opt-in IDE capacity is in-flight IDs."""
    def __init__(self, *, runner, readiness_check, capacity=64,
                 ledger_directory=None, ledger_clock=time):
        if not callable(getattr(runner, "run_code", None)) or not callable(readiness_check):
            raise ValueError("Explicit interactive runner required")
        if type(capacity) is not int or not 1 <= capacity <= 64:
            raise ValueError("Invalid capacity")
        self._runner = runner
        self._readiness = readiness_check
        self._capacity = capacity
        self._lock = Lock()
        self._entries = {}
        self._ledger = None
        self._stdout_sweep_failed = False
        if ledger_directory is not None:
            if not callable(getattr(runner, "run_ide", None)):
                raise ValueError("IDE ledger requires explicit per-run cleanup evidence")
            from execution.ide_run_ledger import IdeRunLedger
            self._ledger = IdeRunLedger(ledger_directory, clock=ledger_clock)
            restore = getattr(runner, "restore_recovery_holds", None)
            if callable(getattr(runner, "run_ide_bound", None)):
                if not callable(restore):
                    raise ValueError("Bound IDE runner requires recovery holds")
                held, ambiguous = self._ledger.recovery_holds()
                restore(held, ambiguous=ambiguous)

    def _ledger_call(self, method, *args):
        try:
            return getattr(self._ledger, method)(*args)
        except Exception:
            # Invalid/corrupt server state is an infrastructure error, not
            # a client validation error (HTTP 422). Fail closed.
            raise JudgeTechnicalError("Run ledger unavailable") from None

    def sweep_expired_stdout(self):
        """Serialize retention with POST, GET, fence and durable completion."""
        with self._lock:
            if self._ledger is None:
                raise ValueError("Explicit IDE ledger required")
            try:
                self._ledger_call("sweep_expired_stdout")
            except Exception:
                self._stdout_sweep_failed = True
                raise
            self._stdout_sweep_failed = False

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
            previous = (self._ledger_call("lookup", run_id) if self._ledger is not None
                        else self._entries.get(run_id))
            if previous is not None:
                old_digest, status, result = previous
                if old_digest != digest:
                    return 409, {"error_code": "RUN_ID_CONFLICT"}
                return status, deepcopy(result)
            if self._ledger is not None and self._stdout_sweep_failed:
                # Retention storage failure must not admit new execution.
                # Existing IDs remain queryable and fenced when durable.
                return 503, {"error_code": "JUDGE_UNAVAILABLE"}
            processing = {**identity, "status": "PROCESSING"}
            if self._ledger is not None:
                processing["box_status"] = "BUSY"
                if not self._ledger_call("reserve", run_id, digest, processing, self._capacity):
                    # No execution admitted; durably seal this ID. Capacity
                    # rejection is terminal, never a permission to retry POST.
                    self._ledger_call("fence_missing", run_id, identity["mode"])
                    return 200, self._ledger_call("lookup", run_id)[2]
            else:
                if len(self._entries) >= self._capacity:
                    return 503, {"error_code": "JUDGE_UNAVAILABLE"}
                self._entries[run_id] = (digest, 202, processing)

        # Only the reserving caller can invoke the sandbox. Never retry a
        # possibly executed request, even when result/cleanup is unavailable.
        box_status = "UNKNOWN"
        pending_release = None
        try:
            if self._ledger is not None:
                bound_runner = getattr(self._runner, "run_ide_bound", None)
                if callable(bound_runner):
                    def bind_box(box_id):
                        with self._lock:
                            self._ledger_call("bind_box", run_id, identity["mode"], box_id)
                    result, evidence, pending_release = bound_runner(
                        request, readiness_check=self._readiness, bind_box=bind_box)
                else:
                    # Preserve the existing synthetic/legacy IDE runner adapter.
                    result, evidence = self._runner.run_ide(request, readiness_check=self._readiness)
                if evidence not in ("RELEASED", "QUARANTINED", "UNKNOWN"):
                    raise JudgeTechnicalError("Invalid box evidence")
                box_status = evidence
                if box_status != "RELEASED":
                    raise JudgeTechnicalError("Box release not verified")
            else:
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

        except BaseException:
            if self._ledger is not None:
                with self._lock:
                    self._ledger.abandon(run_id)
            raise

        with self._lock:
            if self._ledger is not None:
                from execution.ide_run_ledger import unknown_result
                if status != 200:
                    status, body = 200, unknown_result(run_id, identity["mode"], box_status)
                else:
                    body["box_status"] = box_status
                if pending_release is not None:
                    # Serialize GET/fence/POST against publication and the
                    # verified return to the pool. Never re-use before fsync.
                    def publish():
                        self._ledger_call("complete", run_id, digest, status, body)
                    try:
                        released = pending_release(publish)
                    except BaseException:
                        self._ledger.abandon(run_id)
                        raise
                    if released is not True:
                        status, body = 200, unknown_result(
                            run_id, identity["mode"], "QUARANTINED")
                        self._ledger_call("complete", run_id, digest, status, body)
                else:
                    self._ledger_call("complete", run_id, digest, status, body)
            else:
                self._entries[run_id] = (digest, status, deepcopy(body))
        return status, deepcopy(body)

    def get(self, run_id):
        canonical_run_id(run_id)
        with self._lock:
            entry = (self._ledger_call("lookup", run_id) if self._ledger is not None
                     else self._entries.get(run_id))
            if entry is None:
                return 404, {"error_code": "RUN_NOT_FOUND"}
            _, status, result = entry
            return (200 if status == 202 else status), deepcopy(result)

    def fence_missing(self, run_id, mode):
        """Reconcile an IDE run without executing or cancelling it.

        The same mutex and durable ledger serialize fence and POST admission.
        Ordinary GET remains read-only for absent IDs.
        """
        canonical_run_id(run_id)
        if self._ledger is None or mode not in ("RUN_CODE", "RUN_TEST"):
            raise ValueError("Explicit IDE fence required")
        with self._lock:
            entry = self._ledger_call("lookup", run_id)
            if entry is None:
                self._ledger_call("fence_missing", run_id, mode)
                entry = self._ledger_call("lookup", run_id)
            _, status, body = entry
            if body["mode"] != mode:
                return 409, {"error_code": "RUN_ID_CONFLICT"}
            return (200 if status == 202 else status), deepcopy(body)
