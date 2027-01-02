"""Synthetic tests of ledger publication and the pool release boundary."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from execution.pooled_runner import PooledTestRunner
from execution.runs import RunStore
from execution.verdict import JudgeTechnicalError


class Slot:
    def __init__(self):
        self.calls = 0
        self.clean = True

    def is_ready(self, check):
        return self.clean and check() is True

    def run_code(self, row, *, readiness_check):
        self.calls += 1
        return {"status": "DONE", "output": "synthetic"}

    run_test = run_code
    judge = run_code


def payload():
    return {"run_id": str(uuid4()), "mode": "RUN_CODE", "language": "cpp",
            "source_code": "synthetic", "input": ""}


class TestDurableRelease(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.slots = Slot(), Slot()
        self.runner = PooledTestRunner(
            slots=tuple((slot, lambda: True) for slot in self.slots))
        self.store = RunStore(runner=self.runner, readiness_check=lambda: True,
                              ledger_directory=Path(directory.name))

    def test_terminal_write_precedes_reuse(self):
        original = self.store._ledger._write
        seen = []

        def observe(run_id, record):
            if record["body"]["box_status"] == "RELEASED":
                # Trusted test probe, deliberately does not acquire the pool mutex.
                seen.append(self.runner._pool._states[record["box_id"]])
            original(run_id, record)

        with patch.object(self.store._ledger, "_write", side_effect=observe):
            self.assertEqual(self.store.submit(payload())[1]["box_status"], "RELEASED")
        self.assertEqual(seen, ["QUARANTINED"])
        self.assertEqual(self.runner.snapshot(), {0: "IDLE", 1: "IDLE"})

    def test_terminal_failure_quarantines_only_the_affected_box(self):
        row = payload()
        original = self.store._ledger._write

        def fail_terminal(run_id, record):
            if record["body"]["box_status"] == "RELEASED":
                raise OSError("synthetic fsync failure")
            original(run_id, record)

        with patch.object(self.store._ledger, "_write", side_effect=fail_terminal):
            with self.assertRaises(JudgeTechnicalError):
                self.store.submit(row)
        self.assertEqual(self.runner.snapshot(), {0: "QUARANTINED", 1: "IDLE"})
        self.assertEqual(self.store.get(row["run_id"])[1]["box_status"], "UNKNOWN")
        self.assertEqual(self.store.submit(row)[1]["box_status"], "UNKNOWN")
        self.assertEqual(self.store.submit(payload())[1]["box_status"], "RELEASED")
        self.assertEqual([slot.calls for slot in self.slots], [1, 1])

    def test_cleanup_failure_never_publishes_released(self):
        original_run = self.slots[0].run_code

        def dirty(row, *, readiness_check):
            self.slots[0].clean = False
            return original_run(row, readiness_check=readiness_check)

        self.slots[0].run_code = dirty
        original_write = self.store._ledger._write
        written = []

        def observe(run_id, record):
            written.append(record["body"]["box_status"])
            original_write(run_id, record)

        with patch.object(self.store._ledger, "_write", side_effect=observe):
            result = self.store.submit(payload())
        self.assertEqual(result[1]["box_status"], "QUARANTINED")
        self.assertNotIn("output", result[1])
        self.assertNotIn("RELEASED", written)


if __name__ == "__main__":
    unittest.main()
