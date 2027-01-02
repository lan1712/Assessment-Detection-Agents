"""Synthetic only: never calls native Isolate or executes source."""
import gc
import json
import os
import tempfile
import unittest
from unittest.mock import patch
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event
from uuid import uuid4

from execution.runs import RunStore
from execution.verdict import JudgeTechnicalError


def payload(mode="RUN_CODE"):
    row = dict(run_id=str(uuid4()), mode=mode, language="python",
               source_code="synthetic source marker")
    if mode == "RUN_CODE":
        row["input"] = "synthetic input"
    else:
        row["test_cases"] = [dict(test_case_id=str(uuid4()), input="1",
                                  expected_output="1")]
    return row


class Fake:
    def __init__(self):
        self.calls = 0
        self.block = None

    def run_code(self, request, *, readiness_check):
        self.calls += 1
        if self.block:
            self.block()
        return dict(status="DONE", output=request["run_id"] + "\n")

    def run_test(self, request, *, readiness_check):
        self.calls += 1
        cases = request["test_cases"]
        return dict(status="DONE", passed=len(cases), total=len(cases),
                    test_results=[dict(test_case_id=x["test_case_id"], verdict="AC")
                                  for x in cases])


    def run_ide(self, row, *, readiness_check):
        method = self.run_code if row["mode"] == "RUN_CODE" else self.run_test
        return method(row, readiness_check=readiness_check), "RELEASED"


class TestIdeRunLedger(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name)
        self.now = 1000
        self.fake = Fake()

    def store(self, **kwargs):
        return RunStore(runner=self.fake, readiness_check=lambda: True,
                        ledger_directory=self.path, ledger_clock=lambda: self.now,
                        **kwargs)

    def test_65_and_replay(self):
        store = self.store()
        rows = [payload("RUN_CODE" if i % 2 == 0 else "RUN_TEST") for i in range(100)]
        results = [store.submit(row) for row in rows]
        self.assertEqual([x[0] for x in results], [200] * 100)
        for row, result in zip(rows, results):
            self.assertEqual(store.get(row["run_id"]), result)
            self.assertEqual(store.submit(row), result)
        self.assertEqual(self.fake.calls, 100)
        self.assertEqual(store.submit({**rows[0], "input": "different"})[0], 409)

    def test_expiry_is_not_permission_to_reexecute(self):
        store = self.store()
        row = payload()
        self.assertEqual(store.submit(row)[0], 200)
        self.now += 899
        self.assertEqual(store.get(row["run_id"])[0], 200)
        self.now += 1
        self.assertEqual(store.get(row["run_id"])[1]["box_status"], "RELEASED")
        self.assertEqual(store.submit(row)[1]["box_status"], "RELEASED")
        self.assertEqual(store.submit({**row, "input": "different"})[0], 409)
        self.assertEqual(self.fake.calls, 1)

    def test_restart_retains_terminal_and_never_replays(self):
        row = payload()
        store = self.store()
        result = store.submit(row)
        del store
        gc.collect()
        store = self.store()
        self.assertEqual(store.get(row["run_id"]), result)
        self.assertEqual(store.submit(row), result)
        self.assertEqual(self.fake.calls, 1)

    def test_inflight_not_evicted_and_duplicate_not_executed(self):
        store = self.store()
        row = payload()
        entered, release = Event(), Event()
        def block():
            entered.set()
            assert release.wait(5)
        self.fake.block = block
        with ThreadPoolExecutor(max_workers=2) as pool:
            f = pool.submit(store.submit, row)
            try:
                self.assertTrue(entered.wait(5))
                self.now += 1000
                self.assertEqual(store.get(row["run_id"])[1]["status"], "PROCESSING")
                self.assertEqual(store.submit(row)[0], 202)
                self.assertEqual(store.submit({**row, "input": "changed"})[0], 409)
            finally:
                release.set()
            self.assertEqual(f.result(timeout=5)[0], 200)
        self.assertEqual(self.fake.calls, 1)

    def test_interrupted_claim_never_replayed_after_restart(self):
        row = payload()
        store = self.store()
        def interrupt():
            raise KeyboardInterrupt()
        self.fake.block = interrupt
        with self.assertRaises(KeyboardInterrupt):
            store.submit(row)
        del store
        gc.collect()
        self.fake.block = None
        store = self.store()
        self.assertEqual(store.get(row["run_id"])[1]["box_status"], "UNKNOWN")
        self.assertEqual(store.submit(row)[1]["box_status"], "UNKNOWN")
        self.assertEqual(self.fake.calls, 1)

    def test_private_directory_and_single_owner(self):
        os.chmod(self.path, 0o755)
        with self.assertRaises((OSError, ValueError)):
            self.store()
        os.chmod(self.path, 0o700)
        store = self.store()
        with self.assertRaises((OSError, ValueError)):
            self.store()
        self.assertEqual(store.submit(payload())[0], 200)

    def test_sweep_drops_expired_output_without_dropping_reservation(self):
        store = self.store()
        first, second = payload(), payload()
        original = store.submit(first)
        self.now += 901
        self.assertEqual(store.submit(second)[0], 200)
        record = (self.path / (first["run_id"] + ".json")).read_text()
        self.assertNotIn("output", json.loads(record)["body"])
        self.assertEqual(store.submit(first)[1]["box_status"], "RELEASED")
        self.assertEqual(self.fake.calls, 2)

    def test_reservation_storage_failure_never_executes(self):
        store = self.store()
        with patch.object(store._ledger, "_write", side_effect=OSError("disk full")):
            with self.assertRaises(JudgeTechnicalError):
                store.submit(payload())
        self.assertEqual(self.fake.calls, 0)

    def test_terminal_storage_failure_never_replays(self):
        store = self.store()
        row = payload()
        write = store._ledger._write
        def fail_terminal(run_id, record):
            if record["status"] != 202:
                raise OSError("disk full")
            write(run_id, record)
        with patch.object(store._ledger, "_write", side_effect=fail_terminal):
            with self.assertRaises(JudgeTechnicalError):
                store.submit(row)
        self.assertEqual(store.get(row["run_id"])[1]["box_status"], "UNKNOWN")
        self.assertEqual(store.submit(row)[1]["box_status"], "UNKNOWN")
        self.assertEqual(self.fake.calls, 1)

    def test_two_inflight_and_capacity(self):
        store = self.store(capacity=2)
        rows = [payload() for _ in range(3)]
        from threading import Barrier
        barrier = Barrier(3)
        release = Event()
        def block():
            barrier.wait(timeout=5)
            assert release.wait(5)
        self.fake.block = block
        with ThreadPoolExecutor(max_workers=2) as pool:
            jobs = [pool.submit(store.submit, row) for row in rows[:2]]
            try:
                barrier.wait(timeout=5)
                refused = store.submit(rows[2])
                self.assertEqual(refused[1]["box_status"], "RELEASED")
                self.assertEqual(refused[1]["status"], "FAILED")
                self.assertEqual([store.get(r["run_id"])[1]["status"] for r in rows[:2]],
                                 ["PROCESSING", "PROCESSING"])
            finally:
                release.set()
            for row, job in zip(rows, jobs):
                self.assertEqual(job.result(timeout=5)[1]["output"], row["run_id"] + "\n")
        self.fake.block = None
        self.assertEqual(store.submit(rows[2])[0], 409)
        self.assertEqual(store.submit(payload())[0], 200)
        self.assertEqual(self.fake.calls, 3)

    def test_corrupted_reservation_fails_closed(self):
        store = self.store()
        row = payload()
        self.assertEqual(store.submit(row)[0], 200)
        (self.path / (row["run_id"] + ".json")).write_text("{")
        with self.assertRaises(JudgeTechnicalError):
            store.submit(row)
        self.assertEqual(self.fake.calls, 1)

    def test_legacy_unchanged(self):
        store = RunStore(runner=self.fake, readiness_check=lambda: True, capacity=1)
        self.assertEqual(store.submit(payload())[0], 200)
        self.assertEqual(store.submit(payload())[0], 503)


if __name__ == "__main__":
    unittest.main()
