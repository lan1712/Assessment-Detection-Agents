"""Synthetic startup/gate tests; never start native execution."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from uuid import uuid4

from execution.runs import RunStore
from sandbox import native_box_pool
from sandbox.ide_fixture_gate import FixtureGate, fixture_digest


def payload():
    return {"run_id": str(uuid4()), "mode": "RUN_CODE", "language": "cpp",
            "source_code": "synthetic", "input": ""}


class TestFixtureGate(unittest.TestCase):
    def test_exact_payload_and_id_required(self):
        row = payload()
        gate = FixtureGate([fixture_digest(row)])
        self.assertTrue(gate(dict(reversed(list(row.items())))))
        self.assertFalse(gate({**row, "run_id": str(uuid4())}))
        self.assertFalse(gate({**row, "source_code": "other"}))
        self.assertFalse(gate({"mode": "RUN_CODE"}))

    def test_manifest_validation(self):
        row = fixture_digest(payload())
        for bad in ([], [row, row], ["a"], {"digest": row}, ["X" * 64]):
            with self.assertRaises(ValueError):
                FixtureGate(bad)


class TestRestartComposition(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.ledger = Path(tmp.name)
        self.verifiers = [Mock(), Mock()]
        for v in self.verifiers:
            v.verify_pool_idle.return_value = True
            v.verify_environment.return_value = True
        self.enterContext(patch.object(native_box_pool, "EnvironmentVerifier",
                                      side_effect=lambda *, box_id: self.verifiers[box_id]))
        self.runners = [Mock(), Mock()]
        for r in self.runners:
            r.is_ready.side_effect = lambda check: check()
        self.enterContext(patch("execution.test_runner.TestRunner", side_effect=self.runners))

    def compose(self):
        return native_box_pool.make_vm_ide_pool_runner(
            judge_version="synthetic", compiler_versions={"cpp": "fake", "python": "fake"},
            isolate_version="2.7")

    def test_restore_holds_before_checking_idle(self):
        from execution.ide_run_ledger import IdeRunLedger
        from time import time
        ledger = IdeRunLedger(self.ledger, clock=time)
        row = payload()
        ledger.reserve(row["run_id"], bytes.fromhex(fixture_digest(row)),
                       {"run_id": row["run_id"], "mode": row["mode"],
                        "status": "PROCESSING", "box_status": "BUSY"}, 2)
        ledger.bind_box(row["run_id"], row["mode"], 0)
        del ledger
        runner, policy = self.compose()
        self.verifiers[0].verify_pool_idle.return_value = False
        for v in self.verifiers:
            v.verify_pool_idle.assert_not_called()
        store = RunStore(runner=runner, readiness_check=policy,
                         ledger_directory=self.ledger)
        self.assertEqual(runner.startup_readiness(), {0: "HELD", 1: "READY"})
        self.verifiers[0].verify_pool_idle.assert_not_called()
        self.assertEqual(store.get(row["run_id"])[1]["box_status"], "UNKNOWN")

    def test_unheld_dirty_slot_not_ready(self):
        runner, policy = self.compose()
        store = RunStore(runner=runner, readiness_check=policy,
                         ledger_directory=self.ledger)
        self.verifiers[1].verify_pool_idle.return_value = False
        self.assertEqual(runner.startup_readiness(), {0: "READY", 1: "NOT_READY"})
        self.assertIsNotNone(store)

    def test_both_held_not_ready_but_readable(self):
        from execution.ide_run_ledger import IdeRunLedger
        from time import time
        ledger = IdeRunLedger(self.ledger, clock=time)
        rows = [payload(), payload()]
        for box, row in enumerate(rows):
            ledger.reserve(row["run_id"], bytes.fromhex(fixture_digest(row)),
                           {"run_id": row["run_id"], "mode": row["mode"],
                            "status": "PROCESSING", "box_status": "BUSY"}, 2)
            ledger.bind_box(row["run_id"], row["mode"], box)
        del ledger
        runner, policy = self.compose()
        store = RunStore(runner=runner, readiness_check=policy,
                         ledger_directory=self.ledger)
        self.assertEqual(runner.startup_readiness(), {0: "HELD", 1: "HELD"})
        self.assertFalse(runner.is_ready(policy))
        for row in rows:
            self.assertEqual(store.get(row["run_id"])[1]["box_status"], "UNKNOWN")
        for v in self.verifiers:
            v.verify_pool_idle.assert_not_called()
