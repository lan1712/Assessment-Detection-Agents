"""Isolate transport orchestration.

The injected driver owns actual OS security enforcement.

Every execute call must use a fresh Isolate box and
return only after verified cleanup.

No host execution fallback is provided.
"""

from dataclasses import dataclass
from typing import Protocol

from execution.models import (
    ExecutionResult,
    ExecutionStatus,
    PreparationResult,
    PreparationStatus,
)

from sandbox.language_adapters import LanguageAdapter
from sandbox.resource_profiles import ResourceProfile
from sandbox.runtime_evidence import classify_runtime
from sandbox.isolate_metadata import (
    MetadataError,
    parse_metadata,
)


@dataclass(frozen=True, slots=True)
class PhaseEvidence:
    returncode: int
    metadata: bytes
    stdout: bytes
    stdout_overflow: bool
    stderr_overflow: bool
    capture_complete: bool
    cleanup_confirmed: bool
    artifact: bytes | None = None


class RuntimeDriver(Protocol):
    def acquire(self) -> None:
        """Acquire exclusive lifecycle ownership.

        Must reject unavailable or quarantined runtime.
        """
        ...

    def execute(
        self,
        *,
        adapter: LanguageAdapter,
        profile: ResourceProfile,
        phase: str,
        source: bytes | None,
        artifact: bytes | None,
        stdin: bytes,
    ) -> PhaseEvidence:
        """Execute one phase in a fresh Isolate box."""
        ...

    def release(self) -> None:
        """Release ownership after verified cleanup."""
        ...

    def quarantine(self) -> None:
        """Persist runtime quarantine across sessions."""
        ...


def _technical_execution():
    return ExecutionResult(
        status=ExecutionStatus.TECHNICAL_ERROR,
        stdout="",
        runtime_ms=None,
        wall_time_ms=None,
        memory_kib=None,
    )


def _technical_preparation():
    return PreparationResult(
        status=PreparationStatus.TECHNICAL_ERROR
    )


class IsolateRuntimeTransport:
    def __init__(self, *, driver: RuntimeDriver):
        for name in (
            "acquire",
            "execute",
            "release",
            "quarantine",
        ):
            if not callable(getattr(driver, name, None)):
                raise TypeError("Invalid runtime driver")

        self._driver = driver
        self._state = "NEW"
        self._acquired = False
        self._adapter = None
        self._profile = None
        self._source = None
        self._artifact = None
        self._test_count = 0

    def _quarantine(self):
        self._state = "QUARANTINED"

        try:
            self._driver.quarantine()
        except Exception:
            # Never release an uncertain runtime.
            pass

    def _execute(
        self,
        *,
        adapter,
        profile,
        phase,
        source,
        artifact,
        stdin,
    ):
        try:
            evidence = self._driver.execute(
                adapter=adapter,
                profile=profile,
                phase=phase,
                source=source,
                artifact=artifact,
                stdin=stdin,
            )
        except Exception:
            self._quarantine()
            return None, _technical_execution()

        if (
            not isinstance(evidence, PhaseEvidence)
            or evidence.cleanup_confirmed is not True
        ):
            self._quarantine()
            return None, _technical_execution()

        result = classify_runtime(
            returncode=evidence.returncode,
            metadata=evidence.metadata,
            stdout=evidence.stdout,
            stdout_overflow=evidence.stdout_overflow,
            stderr_overflow=evidence.stderr_overflow,
            capture_complete=evidence.capture_complete,
            cleanup_confirmed=evidence.cleanup_confirmed,
        )

        return evidence, result

    def prepare(
        self,
        adapter: LanguageAdapter,
        profile: ResourceProfile,
        source_code: str,
    ) -> PreparationResult:

        if self._state != "NEW":
            return _technical_preparation()

        self._state = "FAILED"

        try:
            if adapter.language != profile.language:
                return _technical_preparation()

            if type(source_code) is not str:
                return _technical_preparation()

            source = source_code.encode("utf-8")

            if len(source) > profile.source_bytes:
                return _technical_preparation()

            self._driver.acquire()
            self._acquired = True

        except Exception:
            return _technical_preparation()

        evidence, result = self._execute(
            adapter=adapter,
            profile=profile,
            phase="prepare",
            source=source,
            artifact=None,
            stdin=b"",
        )

        if result.status is ExecutionStatus.RUNTIME_ERROR:
            try:
                meta = parse_metadata(evidence.metadata)
            except MetadataError:
                return _technical_preparation()

            if (
                meta.status == "RE"
                and meta.exitcode == 1
                and meta.exitsig is None
                and not meta.killed
                and not meta.oom_killed
            ):
                return PreparationResult(
                    status=PreparationStatus.COMPILE_ERROR
                )

            return _technical_preparation()

        if result.status is not ExecutionStatus.SUCCESS:
            return _technical_preparation()

        if adapter.language == "cpp":
            artifact = evidence.artifact

            if (
                type(artifact) is not bytes
                or not 0 < len(artifact) <= profile.artifact_bytes
            ):
                return _technical_preparation()

            self._artifact = artifact

        elif adapter.language == "python":
            if evidence.artifact is not None:
                return _technical_preparation()

            self._source = source

        else:
            return _technical_preparation()

        self._adapter = adapter
        self._profile = profile
        self._state = "PREPARED"

        return PreparationResult(
            status=PreparationStatus.SUCCESS
        )

    def run(
        self,
        adapter: LanguageAdapter,
        profile: ResourceProfile,
        input_data: str,
    ) -> ExecutionResult:

        if self._state != "PREPARED":
            return _technical_execution()

        if (
            adapter != self._adapter
            or profile != self._profile
        ):
            self._state = "FAILED"
            return _technical_execution()

        if self._test_count >= profile.max_test_cases:
            self._state = "FAILED"
            return _technical_execution()

        try:
            if type(input_data) is not str:
                raise ValueError("Invalid input")

            stdin = input_data.encode("utf-8")

            if len(stdin) > 65536:
                raise ValueError("Input exceeds limit")

        except (ValueError, UnicodeError):
            self._state = "FAILED"
            return _technical_execution()

        self._test_count += 1
        self._state = "FAILED"

        _, result = self._execute(
            adapter=adapter,
            profile=profile,
            phase="run",
            source=self._source,
            artifact=self._artifact,
            stdin=stdin,
        )

        if result.status is not ExecutionStatus.TECHNICAL_ERROR:
            self._state = "PREPARED"

        return result

    def cleanup(self) -> None:
        if self._state == "CLOSED":
            return

        if self._state == "QUARANTINED":
            raise RuntimeError("Runtime quarantined")

        if self._acquired:
            try:
                self._driver.release()
            except Exception:
                self._quarantine()
                raise RuntimeError(
                    "Runtime release failed"
                ) from None

        self._acquired = False
        self._source = None
        self._artifact = None
        self._adapter = None
        self._profile = None
        self._state = "CLOSED"
