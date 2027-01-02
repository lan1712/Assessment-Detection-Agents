"""Synthetic ledger/box ownership tests; never starts native sandbox."""
import gc
import json
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

from execution.pooled_runner import PooledTestRunner
from execution.runs import RunStore


def payload():
    return dict(run_id=str(uuid4()), mode="RUN_CODE", language="cpp",
                source_code="synthetic marker", input="")


class Slot:
    def __init__(self, box, directory, barrier=None):
        self.box = box
        self.directory = directory
        self.barrier = barrier
        self.calls = 0
        self.interrupt = False
        self.observed = []

    def is_ready(self, check):
        return check() is True

    def run_code(self, row, *, readiness_check):
        self.calls += 1
        with (self.directory / (row["run_id"] + ".json")).open() as stream:
            self.observed.append(json.load(stream))
        if self.barrier:
            self.barrier.wait(timeout=5)
        if self.interrupt:
            raise KeyboardInterrupt()
        return {"status": "DONE", "output": "synthetic"}

    run_test = run_code
    judge = run_code


class TestIdeBoxBinding(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.now = 1000

    def store(self, *slots):
        runner = PooledTestRunner(slots=tuple((s, lambda: True) for s in slots))
        return RunStore(runner=runner, readiness_check=lambda: True,
                        ledger_directory=self.directory, ledger_clock=lambda: self.now)

    def record(self, row):
        return json.loads((self.directory / (row["run_id"] + ".json")).read_text())

    def test_two_bindings_are_durable_before_execution(self):
        barrier = Barrier(2)
        slots = [Slot(0, self.directory, barrier), Slot(1, self.directory, barrier)]
        store = self.store(*slots)
        rows = [payload(), payload()]
        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(store.submit, rows))
        self.assertEqual([r[1]["box_status"] for r in results], ["RELEASED"] * 2)
        for slot in slots:
            record = slot.observed[0]
            self.assertEqual(record["box_id"], slot.box)
            self.assertEqual(record["status"], 202)
            self.assertEqual(record["body"]["mode"], "RUN_CODE")
        self.assertEqual({self.record(row)["box_id"] for row in rows}, {0, 1})
        self.now += 901
        for row in rows:
            store.get(row["run_id"])
        self.assertEqual({self.record(row)["box_id"] for row in rows}, {0, 1})

    def test_binding_write_failure_never_executes(self):
        slot = Slot(0, self.directory)
        store = self.store(slot)
        row = payload()
        original = store._ledger._write

        def fail_binding(run_id, record):
            if record["status"] == 202 and record.get("box_id") == 0:
                raise OSError("synthetic storage failure")
            original(run_id, record)

        with patch.object(store._ledger, "_write", side_effect=fail_binding):
            result = store.submit(row)
        self.assertEqual(result[1]["box_status"], "UNKNOWN")
        self.assertEqual(slot.calls, 0)
        self.assertEqual(store.submit(row), result)

    def test_interrupted_binding_survives_restart_and_no_replay(self):
        slot = Slot(0, self.directory)
        row = payload()
        store = self.store(slot)
        slot.interrupt = True
        with self.assertRaises(KeyboardInterrupt):
            store.submit(row)
        self.assertEqual(self.record(row)["box_id"], 0)
        del store
        gc.collect()
        slot.interrupt = False
        store = self.store(slot)
        self.assertEqual(store.get(row["run_id"])[1]["box_status"], "UNKNOWN")
        self.assertEqual(store.fence_missing(row["run_id"], row["mode"])[1]["box_status"], "UNKNOWN")
        self.assertEqual(store.submit(row)[1]["box_status"], "UNKNOWN")
        self.assertEqual(slot.calls, 1)

    def test_wrong_mode_or_nonactive_binding_rejected(self):
        slot = Slot(0, self.directory)
        store = self.store(slot)
        row = payload()
        from hashlib import sha256
        record = {"run_id": row["run_id"], "mode": row["mode"],
                  "status": "PROCESSING", "box_status": "BUSY"}
        store._ledger.reserve(row["run_id"], sha256(b"synthetic").digest(), record, 2)
        with self.assertRaises(ValueError):
            store._ledger.bind_box(row["run_id"], "RUN_TEST", 0)
        with self.assertRaises(ValueError):
            store._ledger.bind_box(row["run_id"], row["mode"], True)
        store._ledger.bind_box(row["run_id"], row["mode"], 0)
        with self.assertRaises(ValueError):
            store._ledger.bind_box(row["run_id"], row["mode"], 1)
        store._ledger.abandon(row["run_id"])
        with self.assertRaises(ValueError):
            store._ledger.bind_box(row["run_id"], row["mode"], 0)
        self.assertEqual(self.record(row)["box_id"], 0)


if __name__ == "__main__":
    unittest.main()
