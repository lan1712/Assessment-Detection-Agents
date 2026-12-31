"""Synthetic contract tests; no source execution or sandbox invocation."""
import gc
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest.mock import patch
from uuid import uuid4

from execution.pooled_runner import PooledTestRunner
from execution.runs import RunStore
from execution.verdict import JudgeTechnicalError


def request(mode="RUN_CODE"):
    body = dict(run_id=str(uuid4()), mode=mode, language="python",
                source_code="synthetic marker")
    if mode == "RUN_CODE":
        body["input"] = "synthetic"
    else:
        body["test_cases"] = [dict(test_case_id=str(uuid4()), input="1",
                                   expected_output="1")]
    return body


class Slot:
    def __init__(self):
        self.clean = True
        self.calls = 0
        self.action = None

    def is_ready(self, check):
        return self.clean and check() is True

    def run_code(self, row, *, readiness_check):
        self.calls += 1
        if self.action:
            self.action()
        return dict(status="DONE", output=row["run_id"])

    def run_test(self, row, *, readiness_check):
        self.calls += 1
        cases = row["test_cases"]
        return dict(status="DONE", passed=len(cases), total=len(cases),
                    test_results=[dict(test_case_id=c["test_case_id"], verdict="AC")
                                  for c in cases])

    def judge(self, row, *, readiness_check):
        raise AssertionError("Not an IDE run")


class TestIdeBoxStatus(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.now = 1000
        self.slot = Slot()

    def store(self, *slots, **kwargs):
        runner = PooledTestRunner(slots=tuple((s, lambda: True) for s in (slots or (self.slot,))))
        return RunStore(runner=runner, readiness_check=lambda: True,
                        ledger_directory=self.temp.name, ledger_clock=lambda: self.now,
                        **kwargs)

    def test_release_survives_expiry_and_restart(self):
        store = self.store()
        row = request("RUN_TEST")
        result = store.submit(row)
        self.assertEqual(result[1]["box_status"], "RELEASED")
        self.assertEqual(result[1]["status"], "DONE")
        self.now += 901
        expired = store.get(row["run_id"])
        self.assertEqual(expired, (200, dict(run_id=row["run_id"], mode=row["mode"],
            status="FAILED", error_code="RUN_OUTCOME_UNKNOWN", box_status="RELEASED")))
        del store
        gc.collect()
        store = self.store()
        self.assertEqual(store.get(row["run_id"]), expired)
        self.assertEqual(store.submit(row), expired)
        self.assertEqual(self.slot.calls, 1)

    def test_dirty_box_not_released_other_box_clean(self):
        other = Slot()
        store = self.store(self.slot, other)
        self.slot.action = lambda: setattr(self.slot, "clean", False)
        dirty, good = request(), request()
        first = store.submit(dirty)
        self.assertEqual(first[1]["box_status"], "QUARANTINED")
        self.assertEqual(first[1]["status"], "FAILED")
        self.assertNotIn("output", first[1])
        self.assertEqual(store.submit(good)[1]["box_status"], "RELEASED")
        self.now += 901
        self.assertEqual(store.get(dirty["run_id"])[1]["box_status"], "QUARANTINED")
        self.assertEqual(store.get(good["run_id"])[1]["box_status"], "RELEASED")
        self.assertEqual((self.slot.calls, other.calls), (1, 1))

    def test_busy_and_fence_never_release_inflight(self):
        store = self.store()
        row = request()
        entered, proceed = Event(), Event()
        def action():
            entered.set()
            assert proceed.wait(5)
        self.slot.action = action
        with ThreadPoolExecutor(max_workers=1) as pool:
            f = pool.submit(store.submit, row)
            try:
                self.assertTrue(entered.wait(5))
                self.assertEqual(store.get(row["run_id"])[1]["box_status"], "BUSY")
                self.assertEqual(store.fence_missing(row["run_id"], row["mode"])[1]["box_status"], "BUSY")
                self.assertEqual(store.submit(row)[0], 202)
            finally:
                proceed.set()
            self.assertEqual(f.result(timeout=5)[1]["box_status"], "RELEASED")
        self.assertEqual(self.slot.calls, 1)

    def test_missing_requires_explicit_durable_fence(self):
        store = self.store()
        row = request()
        self.assertEqual(store.get(row["run_id"])[0], 404)
        fenced = store.fence_missing(row["run_id"], row["mode"])
        self.assertEqual(fenced[1]["box_status"], "RELEASED")
        self.assertEqual(store.get(row["run_id"]), fenced)
        self.assertEqual(store.submit(row)[0], 409)
        del store
        gc.collect()
        store = self.store()
        self.assertEqual(store.get(row["run_id"]), fenced)
        self.assertEqual(store.submit(row)[0], 409)
        self.assertEqual(self.slot.calls, 0)

    def test_crash_is_unknown_not_released(self):
        store = self.store()
        row = request()
        self.slot.action = lambda: (_ for _ in ()).throw(KeyboardInterrupt())
        with self.assertRaises(KeyboardInterrupt):
            store.submit(row)
        del store
        gc.collect()
        store = self.store()
        self.assertEqual(store.get(row["run_id"])[1]["box_status"], "UNKNOWN")
        self.assertEqual(store.fence_missing(row["run_id"], row["mode"])[1]["box_status"], "UNKNOWN")
        self.assertEqual(store.submit(row)[1]["box_status"], "UNKNOWN")
        self.assertEqual(self.slot.calls, 1)

    def test_storage_failure_never_returns_release(self):
        store = self.store()
        row = request()
        with patch.object(store._ledger, "_write", side_effect=OSError("disk full")):
            with self.assertRaises(JudgeTechnicalError):
                store.fence_missing(row["run_id"], row["mode"])
        self.assertEqual(store.get(row["run_id"])[0], 404)
        self.assertEqual(self.slot.calls, 0)

    def test_error_with_verified_cleanup_releases_without_reexecution(self):
        store = self.store()
        row = request()
        self.slot.action = lambda: (_ for _ in ()).throw(JudgeTechnicalError("synthetic"))
        result = store.submit(row)
        self.assertEqual(result[1]["status"], "FAILED")
        self.assertEqual(result[1]["box_status"], "RELEASED")
        self.assertEqual(store.submit(row), result)
        self.assertEqual(self.slot.calls, 1)

    def test_fence_wrong_mode_never_changes_existing_record(self):
        store = self.store()
        row = request()
        result = store.submit(row)
        self.assertEqual(store.fence_missing(row["run_id"], "RUN_TEST")[0], 409)
        self.assertEqual(store.get(row["run_id"]), result)

    def test_failed_durability_probe_withholds_acknowledgement(self):
        store = self.store()
        row = request()
        store.submit(row)
        with patch("execution.ide_run_ledger.os.fsync", side_effect=OSError("disk failure")):
            with self.assertRaises(JudgeTechnicalError):
                store.get(row["run_id"])
        self.assertEqual(store.get(row["run_id"])[1]["box_status"], "RELEASED")
        self.assertEqual(self.slot.calls, 1)

    def test_pool_busy_refused_id_is_not_executed_later(self):
        store = self.store()
        first, second = request(), request()
        entered, proceed = Event(), Event()
        def action():
            entered.set()
            assert proceed.wait(5)
        self.slot.action = action
        with ThreadPoolExecutor(max_workers=1) as pool:
            f = pool.submit(store.submit, first)
            try:
                self.assertTrue(entered.wait(5))
                refused = store.submit(second)
                self.assertEqual(refused[1]["box_status"], "RELEASED")
                self.assertEqual(refused[1]["status"], "FAILED")
                self.assertEqual(store.get(first["run_id"])[1]["box_status"], "BUSY")
            finally:
                proceed.set()
            self.assertEqual(f.result(timeout=5)[1]["box_status"], "RELEASED")
        self.assertEqual(store.submit(second), refused)
        self.assertEqual(self.slot.calls, 1)

    def test_legacy_has_no_box_status(self):
        runner = PooledTestRunner(slots=((self.slot, lambda: True),))
        store = RunStore(runner=runner, readiness_check=lambda: True)
        self.assertNotIn("box_status", store.submit(request())[1])


if __name__ == "__main__":
    unittest.main()
