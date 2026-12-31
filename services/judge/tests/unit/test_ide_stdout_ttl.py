"""Synthetic retention tests using real private ledger files, no native runs."""
import gc
import json
import tempfile
import unittest
from pathlib import Path
from threading import Event
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
from uuid import uuid4

from execution.pooled_runner import PooledTestRunner
from execution.runs import RunStore
from execution.verdict import JudgeTechnicalError


def payload(mode="RUN_CODE"):
    row = dict(run_id=str(uuid4()), mode=mode, language="python",
               source_code="synthetic")
    if mode == "RUN_CODE":
        row["input"] = ""
    else:
        row["test_cases"] = [dict(test_case_id=str(uuid4()), input="", expected_output="")]
    return row


class Slot:
    def __init__(self):
        self.calls = 0
        self.action = None

    def is_ready(self, check):
        return check()

    def run_code(self, row, *, readiness_check):
        self.calls += 1
        if self.action:
            self.action()
        return dict(status="DONE", output="stdout-synthetic")

    def run_test(self, row, *, readiness_check):
        self.calls += 1
        return dict(status="DONE", passed=1, total=1,
                    test_results=[dict(test_case_id=row["test_cases"][0]["test_case_id"],
                                       verdict="AC")])

    judge = run_code


class TestStdoutTTL(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        self.now = 1000
        self.slot = Slot()

    def store(self):
        return RunStore(runner=PooledTestRunner(slots=((self.slot, lambda: True),)),
                        readiness_check=lambda: True, ledger_directory=self.path,
                        ledger_clock=lambda: self.now)

    def record(self, row):
        return json.loads((self.path / (row["run_id"] + ".json")).read_text())

    def test_expiry_boundary_and_restart_no_replay(self):
        store = self.store()
        row = payload()
        store.submit(row)
        before = self.record(row)
        self.now += 899
        store.sweep_expired_stdout()
        self.assertEqual(self.record(row), before)
        self.now += 1
        store.sweep_expired_stdout()
        after = self.record(row)
        self.assertNotIn("output", after["body"])
        for field in ("digest", "box_id"):
            self.assertEqual(after[field], before[field])
        for field in ("run_id", "mode", "box_status"):
            self.assertEqual(after["body"][field], before["body"][field])
        self.assertIsNone(after["expires_at"])
        del store
        gc.collect()
        store = self.store()
        self.assertEqual(store.submit(row), (200, after["body"]))
        self.assertEqual(store.submit({**row, "input": "changed"})[0], 409)
        self.assertEqual(self.slot.calls, 1)

    def test_periodic_sweep_stdout_only(self):
        store = self.store()
        first, second = payload(), payload("RUN_TEST")
        store.submit(first)
        store.submit(second)
        before = self.record(second)
        self.now += 901
        store.sweep_expired_stdout()
        self.assertNotIn("output", self.record(first)["body"])
        self.assertEqual(self.record(second), before)
        # Lazy API TTL remains unchanged for RUN_TEST.
        self.assertEqual(store.get(second["run_id"])[1]["status"], "FAILED")

    def test_inflight_never_pruned(self):
        store = self.store()
        row = payload()
        entered, proceed = Event(), Event()
        def block():
            entered.set()
            assert proceed.wait(5)
        self.slot.action = block
        with ThreadPoolExecutor(1) as executor:
            f = executor.submit(store.submit, row)
            try:
                self.assertTrue(entered.wait(5))
                before = self.record(row)
                self.now += 901
                store.sweep_expired_stdout()
                self.assertEqual(self.record(row), before)
            finally:
                proceed.set()
            self.assertEqual(f.result(timeout=5)[0], 200)
        self.assertIn("output", self.record(row)["body"])

    def test_storage_failure_blocks_new_admissions_until_sweep_succeeds(self):
        store = self.store()
        old, new = payload(), payload()
        store.submit(old)
        before = self.record(old)
        self.now += 901
        with patch.object(store._ledger, "_write", side_effect=OSError("synthetic disk failure")):
            with self.assertRaises(JudgeTechnicalError):
                store.sweep_expired_stdout()
            self.assertEqual(self.record(old), before)
            self.assertEqual(store.submit(new)[0], 503)
            self.assertEqual(self.slot.calls, 1)
        store.sweep_expired_stdout()
        self.assertNotIn("output", self.record(old)["body"])
        self.assertEqual(store.submit(new)[0], 200)
        self.assertEqual(self.slot.calls, 2)
