"""Explicit VM-only pool composition for the approved synthetic benchmark.

Not installed by the standard smoke or VPS launcher. Native verifiers and
durable lifecycle guards remain bound to each box; no host fallback.
"""
from execution.pooled_runner import PooledTestRunner
from sandbox.box_layout import BoxLayout
from sandbox.environment_verifier import EnvironmentVerifier
from sandbox.lifecycle_guard import LifecycleGuard
from sandbox.native_runtime_factory import NativeRuntimeFactory


def make_vm_pool_runner(
    *, capacity=1, judge_version, compiler_versions, isolate_version,
    inode_limit=128,
):
    return _make_vm_pool(capacity=capacity, judge_version=judge_version,
                         compiler_versions=compiler_versions, isolate_version=isolate_version,
                         inode_limit=inode_limit, restart=False)


def make_vm_ide_pool_runner(*, judge_version, compiler_versions, isolate_version):
    """Compose two slots; caller MUST restore ledger before serving requests."""
    return _make_vm_pool(capacity=2, judge_version=judge_version,
                         compiler_versions=compiler_versions, isolate_version=isolate_version,
                         inode_limit=128, restart=True)


def _make_vm_pool(*, capacity, judge_version, compiler_versions, isolate_version,
                  inode_limit, restart):
    if type(capacity) is not int or capacity not in (1, 2):
        raise ValueError("Unsupported capacity")
    from execution.test_runner import TestRunner

    slots = []
    verifiers = []
    for box_id in range(capacity):
        layout = BoxLayout(box_id)
        verifier = EnvironmentVerifier(box_id=box_id)
        if not restart and verifier.verify_pool_idle() is not True:
            raise RuntimeError("Native pool preflight failed")
        verifiers.append(verifier)
        factory = NativeRuntimeFactory(
            guard_factory=lambda layout=layout: LifecycleGuard(
                lock_path=layout.lifecycle_lock, state_directory=layout.state,
            ),
            verifier_factory=lambda box_id=box_id: EnvironmentVerifier(box_id=box_id),
            inode_limit=inode_limit,
            box_id=box_id,
        )
        runner = TestRunner(
            backend_factory=factory, judge_version=judge_version,
            compiler_versions=compiler_versions, isolate_version=isolate_version,
        )
        slots.append((runner, verifier.verify_pool_idle))

    def readiness_check():
        # Shared environment policy; actual admission still requires an
        # independently verified idle slot under the pool's reservation lock.
        return any(verifier.verify_environment() is True for verifier in verifiers)

    return PooledTestRunner(slots=tuple(slots)), readiness_check
