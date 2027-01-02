"""Synthetic restart admission tests, no native sandbox execution."""
import gc
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from uuid import uuid4

from execution.pooled_runner import PooledTestRunner
from execution.runs import RunStore
from execution.ide_run_ledger import IdeRunLedger


def payload():
    return dict(run_id=str(uuid4()), mode="RUN_CODE", language="cpp",
                source_code="synthetic", input="")


class Slot:
    def __init__(self, barrier=None, crash=False):
        self.barrier = barrier
        self.crash = crash
        self.calls = []

    def is_ready(self, check):
        return check() is True

    def run_code(self, row, *, readiness_check):
        self.calls.append(row["run_id"])
        if self.barrier:
            self.barrier.wait(timeout=5)
        if self.crash:
            raise KeyboardInterrupt()
        return dict(status="DONE", output="synthetic")

    run_test = run_code
    judge = run_code


class TestRestartHolds(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)

    def store(self, *slots):
        runner = PooledTestRunner(slots=tuple((s, lambda: True) for s in slots))
        return RunStore(runner=runner, readiness_check=lambda: True,
                        ledger_directory=self.directory)

    def test_two_interrupted_boxes_held_even_when_os_idle(self):
        barrier = Barrier(2)
        old_slots = Slot(barrier, True), Slot(barrier, True)
        store = self.store(*old_slots)
        rows = [payload(), payload()]
        with ThreadPoolExecutor(max_workers=2) as executor:
            jobs = [executor.submit(store.submit, row) for row in rows]
            for job in jobs:
                with self.assertRaises(KeyboardInterrupt):
                    job.result(timeout=5)
        del jobs, job, store
        gc.collect()
        slots = Slot(), Slot()
        store = self.store(*slots)
        self.assertEqual(store._runner.snapshot(), {0: "QUARANTINED", 1: "QUARANTINED"})
        self.assertFalse(store._runner.is_ready(lambda: True))
        for row in rows:
            self.assertEqual(store.get(row["run_id"])[1]["box_status"], "UNKNOWN")
            self.assertEqual(store.submit(row)[1]["box_status"], "UNKNOWN")
        self.assertEqual(store.submit(payload())[1]["box_status"], "UNKNOWN")
        self.assertEqual([s.calls for s in slots], [[], []])
        self.assertEqual([len(s.calls) for s in old_slots], [1, 1])

    def test_only_unresolved_box_held(self):
        store = self.store(Slot(crash=True), Slot())
        old = payload()
        with self.assertRaises(KeyboardInterrupt):
            store.submit(old)
        del store
        gc.collect()
        slots = Slot(), Slot()
        store = self.store(*slots)
        self.assertEqual(store._runner.snapshot(), {0: "QUARANTINED", 1: "IDLE"})
        third = payload()
        self.assertEqual(store.submit(third)[1]["box_status"], "RELEASED")
        self.assertEqual(slots[0].calls, [])
        self.assertEqual(slots[1].calls, [third["run_id"]])
        self.assertEqual(store.get(old["run_id"])[1]["box_status"], "UNKNOWN")

    def test_legacy_unmapped_unknown_holds_all(self):
        from hashlib import sha256
        row = payload()
        ledger = IdeRunLedger(self.directory, clock=lambda: 1000)
        ledger.reserve(row["run_id"], sha256(b"old").digest(),
                       {"run_id": row["run_id"], "mode": row["mode"],
                        "status": "PROCESSING", "box_status": "BUSY"}, 2)
        record = ledger._read(row["run_id"])
        del record["box_id"]
        ledger._write(row["run_id"], record)
        del ledger
        gc.collect()
        store = self.store(Slot(), Slot())
        self.assertEqual(store._runner.snapshot(), {0: "QUARANTINED", 1: "QUARANTINED"})
        self.assertEqual(store.get(row["run_id"])[1]["box_status"], "UNKNOWN")

    def test_released_record_does_not_hold_box(self):
        store = self.store(Slot(), Slot())
        row = payload()
        self.assertEqual(store.submit(row)[1]["box_status"], "RELEASED")
        del store
        gc.collect()
        store = self.store(Slot(), Slot())
        self.assertEqual(store._runner.snapshot(), {0: "IDLE", 1: "IDLE"})


if __name__ == "__main__":
    unittest.main()
