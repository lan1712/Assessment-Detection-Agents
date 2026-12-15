"""Fail-closed orchestration for native Isolate phases.

OS operations must independently enforce and verify
sandbox prerequisites. No host execution fallback.
"""

from typing import Protocol

from sandbox.language_adapters import get_language_adapter
from sandbox.resource_profiles import get_resource_profile
from sandbox.runtime_transport import PhaseEvidence


class LinuxRuntimeError(RuntimeError):
    pass


class LinuxOperations(Protocol):
    def verify_idle(self): ...

    def initialize(self, *, limits, inode_limit): ...

    def verify_quota(self, *, limits, inode_limit): ...

    def stage(self, *, adapter, source, artifact): ...

    def execute(
        self, *, adapter, profile, phase, stdin
    ): ...

    def verify_empty_cgroup(self): ...

    def extract_artifact(
        self, *, adapter, maximum_bytes
    ): ...

    def cleanup(self): ...

    def verify_clean(self): ...


class LinuxRuntimeDriver:
    def __init__(
        self,
        *,
        guard,
        operations: LinuxOperations,
        inode_limit: int,
    ):
        if (
            type(inode_limit) is not int
            or inode_limit <= 0
        ):
            raise ValueError("Invalid inode limit")

        self._guard = guard
        self._operations = operations
        self._inode_limit = inode_limit
        self._state = "NEW"

    def acquire(self):
        if self._state != "NEW":
            raise LinuxRuntimeError(
                "Invalid acquisition state"
            )

        try:
            self._guard.acquire()
        except Exception:
            self._state = "FAILED"
            raise LinuxRuntimeError(
                "Runtime acquisition failed"
            ) from None

        self._state = "OWNED"

    def quarantine(self):
        if self._state == "QUARANTINED":
            return

        if self._state not in ("OWNED", "EXECUTING"):
            raise LinuxRuntimeError(
                "Runtime not owned"
            )

        self._state = "QUARANTINED"

        try:
            self._guard.quarantine()
        except Exception:
            raise LinuxRuntimeError(
                "Quarantine persistence failed"
            ) from None

    def release(self):
        if self._state != "OWNED":
            raise LinuxRuntimeError(
                "Unsafe lifecycle release"
            )

        try:
            self._guard.release()
        except Exception:
            self._state = "QUARANTINED"
            raise LinuxRuntimeError(
                "Lifecycle release failed"
            ) from None

        self._state = "CLOSED"

    def _validate(
        self,
        adapter,
        profile,
        phase,
        source,
        artifact,
        stdin,
    ):
        if adapter != get_language_adapter(
            adapter.language
        ):
            raise ValueError("Invalid adapter")

        if profile != get_resource_profile(
            adapter.language,
            profile.name,
        ):
            raise ValueError("Invalid profile")

        if phase not in ("prepare", "run"):
            raise ValueError("Invalid phase")

        if type(stdin) is not bytes or len(stdin) > 65536:
            raise ValueError("Invalid stdin")

        if phase == "prepare" and stdin:
            raise ValueError("Unexpected prepare stdin")

        needs_source = (
            phase == "prepare"
            or adapter.language == "python"
        )

        if needs_source:
            if (
                type(source) is not bytes
                or len(source) > profile.source_bytes
                or artifact is not None
            ):
                raise ValueError("Invalid source staging")

            source.decode("utf-8")

        else:
            if (
                source is not None
                or type(artifact) is not bytes
                or not 0 < len(artifact)
                    <= profile.artifact_bytes
            ):
                raise ValueError("Invalid artifact staging")

    def execute(
        self,
        *,
        adapter,
        profile,
        phase,
        source,
        artifact,
        stdin,
    ):
        if self._state != "OWNED":
            raise LinuxRuntimeError(
                "Runtime not available"
            )

        self._state = "EXECUTING"

        ops = self._operations

        try:
            self._validate(
                adapter, profile, phase,
                source, artifact, stdin,
            )

            limits = (
                profile.prepare
                if phase == "prepare"
                else profile.run
            )

            ops.verify_idle()

            ops.initialize(
                limits=limits,
                inode_limit=self._inode_limit,
            )

            ops.verify_quota(
                limits=limits,
                inode_limit=self._inode_limit,
            )

            ops.stage(
                adapter=adapter,
                source=source,
                artifact=artifact,
            )

            capture = ops.execute(
                adapter=adapter,
                profile=profile,
                phase=phase,
                stdin=stdin,
            )

            ops.verify_empty_cgroup()

            compiled = None

            if (
                phase == "prepare"
                and adapter.language == "cpp"
                and capture.returncode == 0
                and capture.capture_complete is True
                and capture.stdout_overflow is False
                and capture.stderr_overflow is False
            ):
                from sandbox.artifact_validation import ArtifactSizeError

                try:
                    compiled = ops.extract_artifact(
                        adapter=adapter,
                        maximum_bytes=profile.artifact_bytes,
                    )
                except ArtifactSizeError:
                    # Reject this job, but still clean and verify the box.
                    compiled = None
                else:
                    if (
                        type(compiled) is not bytes
                        or not 0 < len(compiled)
                            <= profile.artifact_bytes
                    ):
                        raise ValueError("Invalid artifact")

            ops.cleanup()
            ops.verify_clean()

            result = PhaseEvidence(
                returncode=capture.returncode,
                metadata=capture.metadata,
                stdout=capture.stdout,
                stdout_overflow=capture.stdout_overflow,
                stderr_overflow=capture.stderr_overflow,
                capture_complete=capture.capture_complete,
                cleanup_confirmed=True,
                artifact=compiled,
            )

        except Exception:
            self.quarantine()

            raise LinuxRuntimeError(
                "Runtime phase failed"
            ) from None

        self._state = "OWNED"

        return result
