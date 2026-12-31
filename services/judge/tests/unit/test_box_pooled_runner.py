"""Synthetic dispatch and idempotency tests. No real subprocesses."""
import unittest
import sys
from types import ModuleType
from unittest.mock import patch, MagicMock
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

from execution.pooled_runner import PooledTestRunner
from execution.runs import RunStore
from execution.verdict import JudgeTechnicalError
from sandbox.box_layout import BoxLayout
from sandbox import native_box_pool


class Slot:
    def __init__(self, box, barrier=None):
        self.box = box
        self.barrier = barrier
        self.calls = []
        self.clean = True

    def is_ready(self, check):
        return self.clean and check() is True

    def run_code(self, request, *, readiness_check):
        if not readiness_check():
            raise JudgeTechnicalError("not ready")
        self.calls.append(request["run_id"])
        if self.barrier is not None:
            self.barrier.wait(timeout=5)
            self.barrier.wait(timeout=5)
        return {"status": "DONE", "output": request["input"] + "\n"}

    def run_test(self, request, *, readiness_check):
        self.calls.append(request["run_id"])
        return {"status": "DONE", "passed": 0, "total": 0, "test_results": []}

    def judge(self, request, *, readiness_check):
        self.calls.append(request["job_id"])
        return {"success": True}


def check():
    return True


def payload(value):
    return {
        "run_id": str(uuid4()), "mode": "RUN_CODE", "language": "cpp",
        "source_code": "synthetic", "input": value,
    }


def make(*slots):
    return PooledTestRunner(slots=tuple((slot, check) for slot in slots))


class TestPooledRunner(unittest.TestCase):
    def test_single_slot_all_modes(self):
        slot = Slot(0)
        runner = make(slot)
        self.assertTrue(runner.is_ready(check))
        request = payload("A")
        self.assertEqual(runner.run_code(request, readiness_check=check)["output"], "A\n")
        runner.run_test(request, readiness_check=check)
        runner.judge({"job_id": "synthetic"}, readiness_check=check)
        self.assertEqual(slot.calls, [request["run_id"], request["run_id"], "synthetic"])
        self.assertEqual(runner.snapshot(), {0: "IDLE"})

    def test_two_concurrent_unique_runs_and_deduplication(self):
        barrier = Barrier(3)
        slots = Slot(0, barrier), Slot(1, barrier)
        runner = make(*slots)
        store = RunStore(runner=runner, readiness_check=check)
        a, b = payload("A"), payload("B")
        with ThreadPoolExecutor(max_workers=2) as executor:
            futures = [executor.submit(store.submit, p) for p in (a, b)]
            barrier.wait(timeout=5)
            try:
                self.assertEqual(runner.snapshot(), {0: "LEASED", 1: "LEASED"})
                self.assertFalse(runner.is_ready(check))
                self.assertEqual(store.submit(a)[0], 202)
                with self.assertRaises(JudgeTechnicalError) as error:
                    runner.run_code(payload("C"), readiness_check=check)
                self.assertTrue(error.exception.retryable)
            finally:
                barrier.wait(timeout=5)
            for f, p in zip(futures, (a, b)):
                status, result = f.result(timeout=5)
                self.assertEqual(status, 200)
                self.assertEqual(result["run_id"], p["run_id"])
                self.assertEqual(result["output"], p["input"] + "\n")
                self.assertEqual(store.submit(p), (status, result))
        self.assertEqual(sorted(sum((s.calls for s in slots), [])),
                         sorted([a["run_id"], b["run_id"]]))
        self.assertEqual(runner.snapshot(), {0: "IDLE", 1: "IDLE"})

    def test_cleanup_failure_discards_success(self):
        slot = Slot(0)

        def dirty_result(request, *, readiness_check):
            slot.clean = False
            return {"status": "DONE", "output": "unverified"}

        slot.run_code = dirty_result
        runner = make(slot)
        store = RunStore(runner=runner, readiness_check=check)
        status, body = store.submit(payload("A"))
        self.assertEqual((status, body), (503, {"error_code": "JUDGE_UNAVAILABLE"}))
        self.assertEqual(runner.snapshot(), {0: "QUARANTINED"})

    def test_unready_slot_never_executes(self):
        first, second = Slot(0), Slot(1)
        first.clean = False
        runner = make(first, second)
        runner.run_code(payload("B"), readiness_check=check)
        self.assertEqual(first.calls, [])
        self.assertEqual(len(second.calls), 1)
        self.assertEqual(runner.snapshot(), {0: "QUARANTINED", 1: "IDLE"})

    def test_policy_failure_never_reserves(self):
        slot = Slot(0)
        runner = make(slot)
        for policy in (None, lambda: False, lambda: 1):
            self.assertFalse(runner.is_ready(policy))
            with self.assertRaises(JudgeTechnicalError):
                runner.run_code(payload("A"), readiness_check=policy)
        self.assertEqual(slot.calls, [])

    def test_execution_error_clean_slot_reusable_without_retry(self):
        slot = Slot(0)
        calls = []

        def error(request, *, readiness_check):
            calls.append(request["run_id"])
            raise JudgeTechnicalError("synthetic")

        slot.run_code = error
        runner = make(slot)
        with self.assertRaises(JudgeTechnicalError):
            runner.run_code(payload("A"), readiness_check=check)
        self.assertEqual(len(calls), 1)
        self.assertEqual(runner.snapshot(), {0: "IDLE"})

    def test_distinct_runner_instances_required(self):
        slot = Slot(0)
        with self.assertRaises(ValueError):
            make(slot, slot)
        with self.assertRaises(ValueError):
            make()
        with self.assertRaises(ValueError):
            make(Slot(0), Slot(1), Slot(2))


class TestVMComposition(unittest.TestCase):
    def setUp(self):
        self.verifiers = [MagicMock(), MagicMock()]
        for verifier in self.verifiers:
            verifier.verify_pool_idle.return_value = True
            verifier.verify_environment.return_value = True
        self.verify_factory = self.enterContext(patch.object(
            native_box_pool, "EnvironmentVerifier",
            side_effect=lambda *, box_id: self.verifiers[box_id],
        ))
        self.runners = [MagicMock(), MagicMock()]
        self.test_runner = MagicMock(side_effect=self.runners)
        module = ModuleType("execution.test_runner")
        module.TestRunner = self.test_runner
        self.enterContext(patch.dict(sys.modules, {"execution.test_runner": module}))
        self.versions = {
            "judge_version": "synthetic", "compiler_versions": {"cpp": "mock", "python": "mock"},
            "isolate_version": "2.7",
        }

    def test_default_composes_only_box_zero(self):
        runner, policy = native_box_pool.make_vm_pool_runner(**self.versions)
        self.assertEqual(runner.snapshot(), {0: "IDLE"})
        self.verify_factory.assert_called_once_with(box_id=0)
        self.assertTrue(policy())

    def test_composition_binds_guard_and_verifier_to_each_box(self):
        runner, policy = native_box_pool.make_vm_pool_runner(capacity=2, **self.versions)
        self.assertEqual(runner.snapshot(), {0: "IDLE", 1: "IDLE"})
        self.assertTrue(policy())
        for box, call in enumerate(self.test_runner.call_args_list):
            layout = BoxLayout(box)
            factory = call.kwargs["backend_factory"]
            guard = factory._guard_factory()
            self.assertEqual(guard._lock_path, layout.lifecycle_lock)
            self.assertEqual(guard._state_directory, layout.state)
            self.assertIs(factory._verifier_factory(), self.verifiers[box])
            self.assertEqual(factory._layout.box_id, box)

    def test_fails_preflight_if_second_box_is_not_clean(self):
        self.verifiers[1].verify_pool_idle.return_value = False
        with self.assertRaises(RuntimeError):
            native_box_pool.make_vm_pool_runner(capacity=2, **self.versions)
        self.assertEqual(self.test_runner.call_count, 1)


if __name__ == "__main__":
    unittest.main()
