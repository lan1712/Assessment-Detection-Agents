"""Synthetic tests of explicit offline recovery; no native execution."""
import gc
import tempfile
import unittest
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from execution.ide_run_ledger import IdeRunLedger
from execution.pooled_runner import PooledTestRunner
from execution.runs import RunStore


def payload():
    return dict(run_id=str(uuid4()), mode="RUN_CODE", language="cpp",
                source_code="synthetic", input="")


class Slot:
    def __init__(self, interrupt=False):
        self.interrupt = interrupt
        self.calls = []

    def is_ready(self, check):
        return check() is True

    def run_code(self, row, *, readiness_check):
        self.calls.append(row["run_id"])
        if self.interrupt:
            raise KeyboardInterrupt()
        return dict(status="DONE", output="synthetic")

    run_test = run_code
    judge = run_code


@contextmanager
def verified(box_id):
    yield True


@contextmanager
def dirty(box_id):
    yield False


class TestReconcile(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        self.now = 1000

    def store(self, *slots):
        runner = PooledTestRunner(slots=tuple((s, lambda: True) for s in slots))
        return RunStore(runner=runner, readiness_check=lambda: True,
                        ledger_directory=self.path, ledger_clock=lambda: self.now)

    def interrupted(self):
        slots = Slot(True), Slot(True)
        store = self.store(*slots)
        rows = [payload(), payload()]
        for row in rows:
            with self.assertRaises(KeyboardInterrupt):
                store.submit(row)
        del store
        gc.collect()
        return rows, slots

    def ledger(self):
        return IdeRunLedger(self.path, clock=lambda: self.now)

    def test_reconcile_first_then_third_runs(self):
        rows, old_slots = self.interrupted()
        ledger = self.ledger()
        row = rows[0]
        result = ledger.reconcile_unknown(row["run_id"], row["mode"], 0, verified)
        self.assertEqual(result["box_status"], "RELEASED")
        self.assertEqual(result["status"], "FAILED")
        self.assertEqual(result["error_code"], "RUN_OUTCOME_UNKNOWN")
        self.assertEqual(ledger.reconcile_unknown(row["run_id"], row["mode"], 0, dirty), result)
        self.assertEqual(ledger.lookup(rows[1]["run_id"])[2]["box_status"], "UNKNOWN")
        del ledger
        gc.collect()
        slots = Slot(), Slot()
        store = self.store(*slots)
        self.assertEqual(store._runner.snapshot(), {0: "IDLE", 1: "QUARANTINED"})
        self.assertEqual(store.submit(row)[1], result)
        third = payload()
        self.assertEqual(store.submit(third)[1]["box_status"], "RELEASED")
        self.assertEqual([s.calls for s in slots], [[third["run_id"]], []])
        self.assertEqual([len(s.calls) for s in old_slots], [1, 1])

    def test_wrong_identity_and_dirty_never_release(self):
        rows, _ = self.interrupted()
        ledger = self.ledger()
        row = rows[0]
        for mode, box, check in (("RUN_TEST", 0, verified), (row["mode"], 1, verified),
                                 (row["mode"], 0, dirty)):
            with self.assertRaises((ValueError, RuntimeError)):
                ledger.reconcile_unknown(row["run_id"], mode, box, check)
        self.assertEqual(ledger.lookup(row["run_id"])[2]["box_status"], "UNKNOWN")

    def test_write_failure_keeps_reservation(self):
        rows, _ = self.interrupted()
        ledger = self.ledger()
        row = rows[0]
        with patch.object(ledger, "_write", side_effect=OSError("synthetic disk failure")):
            with self.assertRaises(OSError):
                ledger.reconcile_unknown(row["run_id"], row["mode"], 0, verified)
        self.assertEqual(ledger.lookup(row["run_id"])[2]["box_status"], "UNKNOWN")

    def test_ambiguous_binding_rejected(self):
        rows, _ = self.interrupted()
        ledger = self.ledger()
        record = ledger._read(rows[1]["run_id"])
        ledger._write(rows[1]["run_id"], {**record, "box_id": 0})
        with self.assertRaises(ValueError):
            ledger.reconcile_unknown(rows[0]["run_id"], rows[0]["mode"], 0, verified)

    def test_success_not_overwritten(self):
        store = self.store(Slot(), Slot())
        row = payload()
        original = store.submit(row)[1]
        del store
        gc.collect()
        ledger = self.ledger()
        with self.assertRaises(ValueError):
            ledger.reconcile_unknown(row["run_id"], row["mode"], 0, verified)
        self.assertEqual(ledger.lookup(row["run_id"])[2], original)


class TestNativeRecoveryAdapter(unittest.TestCase):
    def test_lock_held_during_verification_and_publication(self):
        import stat
        from types import SimpleNamespace
        from sandbox.ide_recovery import verified_clean_box
        events = []
        verifier = SimpleNamespace(box_id=1,
            verify_pool_idle=lambda: events.append("verified") or True)
        info = SimpleNamespace(st_mode=stat.S_IFREG | 0o660, st_uid=0,
                               st_gid=986, st_nlink=1)
        with patch("sandbox.ide_recovery.os.open", return_value=77) as opened, \
                patch("sandbox.ide_recovery.os.fstat", return_value=info), \
                patch("sandbox.ide_recovery.fcntl.flock", side_effect=lambda *args: events.append("locked")), \
                patch("sandbox.ide_recovery.os.close", side_effect=lambda fd: events.append("closed")):
            with verified_clean_box(1, verifier) as confirmed:
                self.assertIs(confirmed, True)
                events.append("published")
        self.assertEqual(events, ["locked", "verified", "published", "closed"])
        self.assertEqual(str(opened.call_args.args[0]), "/var/lib/judge-runtime/box-1/lifecycle.lock")

    def test_busy_lock_cannot_reach_verifier(self):
        import stat
        from types import SimpleNamespace
        from unittest.mock import Mock
        from sandbox.ide_recovery import verified_clean_box
        verifier = SimpleNamespace(box_id=0, verify_pool_idle=Mock())
        info = SimpleNamespace(st_mode=stat.S_IFREG | 0o660, st_uid=0,
                               st_gid=986, st_nlink=1)
        with patch("sandbox.ide_recovery.os.open", return_value=77), \
                patch("sandbox.ide_recovery.os.fstat", return_value=info), \
                patch("sandbox.ide_recovery.fcntl.flock", side_effect=BlockingIOError()), \
                patch("sandbox.ide_recovery.os.close") as close:
            with self.assertRaises(BlockingIOError):
                with verified_clean_box(0, verifier):
                    self.fail("Must not yield without lock")
        verifier.verify_pool_idle.assert_not_called()
        close.assert_called_once_with(77)

    def test_stale_or_dirty_box_never_yields(self):
        import stat
        from types import SimpleNamespace
        from sandbox.ide_recovery import verified_clean_box
        verifier = SimpleNamespace(box_id=0, verify_pool_idle=lambda: False)
        info = SimpleNamespace(st_mode=stat.S_IFREG | 0o660, st_uid=0,
                               st_gid=986, st_nlink=1)
        with patch("sandbox.ide_recovery.os.open", return_value=77), \
                patch("sandbox.ide_recovery.os.fstat", return_value=info), \
                patch("sandbox.ide_recovery.fcntl.flock"), \
                patch("sandbox.ide_recovery.os.close") as close:
            with self.assertRaises(RuntimeError):
                with verified_clean_box(0, verifier):
                    self.fail("Dirty box cannot be released")
        close.assert_called_once_with(77)


if __name__ == "__main__":
    unittest.main()
