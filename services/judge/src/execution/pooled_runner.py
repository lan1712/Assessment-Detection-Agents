"""Opt-in bounded dispatch to independent submission runners.

One process must own the pool. No queue, automatic retries, or external API
changes are introduced. Native durable lifecycle checks remain mandatory.
"""
from execution.verdict import JudgeTechnicalError
from sandbox.box_pool import BoxPool, PoolBusy, PoolUnavailable


class PooledTestRunner:
    __test__ = False

    def __init__(self, *, slots):
        # Each ordered pair is (runner, trusted slot-specific idle check).
        if type(slots) is not tuple or len(slots) not in (1, 2):
            raise ValueError("One or two configured runner slots required")
        for pair in slots:
            if type(pair) is not tuple or len(pair) != 2:
                raise ValueError("Invalid runner slot")
            runner, check = pair
            if not callable(check) or not all(
                callable(getattr(runner, method, None))
                for method in ("is_ready", "judge", "run_code", "run_test")
            ):
                raise ValueError("Configured runner and idle check required")
        if len({id(pair[0]) for pair in slots}) != len(slots):
            raise ValueError("Runner slots must be independent")
        self._slots = slots
        self._pool = BoxPool(capacity=len(slots), verify_idle=self._slot_ready)

    def restore_recovery_holds(self, box_ids, *, ambiguous):
        self._pool.restore_recovery_holds(box_ids, ambiguous=ambiguous)

    def startup_readiness(self):
        """Before serving: check unheld slots; never touch a held box."""
        states = self._pool.snapshot()
        if "LEASED" in states.values():
            raise RuntimeError("Startup readiness requires no active leases")
        return {box: ("HELD" if state == "QUARANTINED" else
                      "READY" if self._slot_ready(box) else "NOT_READY")
                for box, state in states.items()}

    def _slot_ready(self, box_id):
        runner, check = self._slots[box_id]
        try:
            return runner.is_ready(check) is True
        except Exception:
            return False

    @staticmethod
    def _policy_ready(check):
        try:
            return callable(check) and check() is True
        except Exception:
            return False

    def is_ready(self, readiness_check):
        return self._policy_ready(readiness_check) and self._pool.has_ready()

    def _return_slot(self, lease):
        try:
            confirmed = self._slot_ready(lease.box_id)
        except BaseException:
            self._pool.quarantine(lease)
            raise
        try:
            self._pool.release(lease, cleanup_confirmed=confirmed)
        except PoolUnavailable:
            raise JudgeTechnicalError("Sandbox cleanup not confirmed") from None

    def _dispatch(self, method, request, readiness_check, *, report_box=False,
                  bind_box=None):
        # Bound IDE calls return a pending release, not an idle box.
        def no_lease(status):
            return (None, status, None) if bind_box is not None else (None, status)

        if not self._policy_ready(readiness_check):
            if report_box:
                return no_lease("UNKNOWN")
            raise JudgeTechnicalError("Judge is unavailable")
        try:
            lease = self._pool.acquire()
        except PoolBusy:
            if report_box:
                # This reservation never acquired a box. RunStore will fence it.
                return no_lease("RELEASED")
            raise JudgeTechnicalError("Judge is busy", retryable=True) from None
        except PoolUnavailable:
            if report_box:
                return no_lease("UNKNOWN")
            raise JudgeTechnicalError("Judge is unavailable") from None
        if bind_box is not None:
            try:
                # Never invoke the native runner until the assignment is durable.
                bind_box(lease.box_id)
            except BaseException:
                self._pool.quarantine(lease)
                raise
        runner, check = self._slots[lease.box_id]
        try:
            result = getattr(runner, method)(request, readiness_check=check)
        except Exception:
            # No retry; reuse only if native lifecycle and idle are confirmed.
            if report_box:
                if bind_box is not None:
                    return None, "RELEASED", self._pending_release(lease)
                return self._ide_return(lease, None)
            self._return_slot(lease)
            raise
        except BaseException:
            self._pool.quarantine(lease)
            raise
        if report_box:
            if bind_box is not None:
                return result, "RELEASED", self._pending_release(lease)
            return self._ide_return(lease, result)
        self._return_slot(lease)
        return result

    def _pending_release(self, lease):
        """One-shot trusted finalizer; keeps the lease until ledger publication."""
        def finalize(publish):
            try:
                confirmed = self._slot_ready(lease.box_id)
            except BaseException:
                self._pool.quarantine(lease)
                raise
            try:
                self._pool.release(lease, cleanup_confirmed=confirmed,
                                   before_idle=publish)
            except PoolUnavailable:
                return False
            return True
        return finalize

    def _ide_return(self, lease, result):
        try:
            self._return_slot(lease)
        except JudgeTechnicalError:
            # _return_slot raises only when the release verification failed.
            state = self._pool.snapshot().get(lease.box_id)
            return None, "QUARANTINED" if state == "QUARANTINED" else "UNKNOWN"
        return result, "RELEASED"

    def run_ide(self, request, *, readiness_check):
        """Return result and per-run cleanup outcome; never infer from global readiness."""
        if request["mode"] not in ("RUN_CODE", "RUN_TEST"):
            raise ValueError("Invalid IDE mode")
        method = "run_test" if request["mode"] == "RUN_TEST" else "run_code"
        return self._dispatch(method, request, readiness_check, report_box=True)

    def run_ide_bound(self, request, *, readiness_check, bind_box):
        """Return provisional evidence and a finalizer requiring durable publish.

        Only RunStore calls this trusted adapter. RELEASED is provisional when
        a finalizer is present and must never be emitted before it succeeds.
        """
        if request["mode"] not in ("RUN_CODE", "RUN_TEST") or not callable(bind_box):
            raise ValueError("Invalid IDE binding")
        method = "run_test" if request["mode"] == "RUN_TEST" else "run_code"
        return self._dispatch(method, request, readiness_check, report_box=True,
                              bind_box=bind_box)

    def judge(self, request, *, readiness_check=None):
        return self._dispatch("judge", request, readiness_check)

    def run_code(self, request, *, readiness_check):
        return self._dispatch("run_code", request, readiness_check)

    def run_test(self, request, *, readiness_check):
        return self._dispatch("run_test", request, readiness_check)

    def snapshot(self):
        return self._pool.snapshot()
