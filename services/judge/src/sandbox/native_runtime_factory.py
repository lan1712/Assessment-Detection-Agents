"""Explicit native runtime composition.

Factories must provide fresh, unacquired lifecycle guards
and trusted environment verifiers.

Construction must not initialize a sandbox or acquire
runtime ownership.

No mock backend, host execution or permissive verifier
is provided as a fallback.
"""

from sandbox.box_layout import BoxLayout
from sandbox.linux_operations import NativeLinuxOperations
from sandbox.linux_runtime_driver import LinuxRuntimeDriver
from sandbox.runtime_transport import IsolateRuntimeTransport
from sandbox.isolate_runner import IsolateSandboxRunner


class NativeRuntimeFactory:
    def __init__(
        self,
        *,
        guard_factory,
        verifier_factory,
        inode_limit,
        box_id=0,
    ):
        if not callable(guard_factory):
            raise ValueError(
                "Lifecycle guard factory required"
            )

        if not callable(verifier_factory):
            raise ValueError(
                "Trusted verifier factory required"
            )

        if (
            type(inode_limit) is not int
            or inode_limit <= 0
        ):
            raise ValueError(
                "Explicit positive inode limit required"
            )

        self._layout = BoxLayout(box_id)
        self._guard_factory = guard_factory
        self._verifier_factory = verifier_factory
        self._inode_limit = inode_limit

    def __call__(self):
        guard = self._guard_factory()
        verifier = self._verifier_factory()

        box_kwargs = {"box_id": self._layout.box_id} if self._layout.box_id else {}
        operations = NativeLinuxOperations(
            verifier=verifier,
            **box_kwargs,
        )

        driver = LinuxRuntimeDriver(
            guard=guard,
            operations=operations,
            inode_limit=self._inode_limit,
        )

        transport = IsolateRuntimeTransport(
            driver=driver,
        )

        return IsolateSandboxRunner(
            transport=transport,
        )
