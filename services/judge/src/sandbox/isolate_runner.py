"""Native sandbox lifecycle orchestration.

Requires an explicitly supplied runtime transport.
No host execution or synthetic fallback is provided.

A runner owns one submission session and must not
be shared between concurrent requests.
"""

from enum import Enum
from typing import Protocol

from execution.models import (
    ExecutionResult,
    ExecutionStatus,
    PreparationResult,
    PreparationStatus,
)
from sandbox.interface import SandboxBackend
from sandbox.language_adapters import (
    LanguageAdapter,
    get_language_adapter,
)
from sandbox.resource_profiles import (
    ResourceProfile,
    get_resource_profile,
)


class RunnerState(str, Enum):
    NEW = "NEW"
    PREPARED = "PREPARED"
    FAILED = "FAILED"
    CLOSED = "CLOSED"
    QUARANTINED = "QUARANTINED"


class RuntimeTransport(Protocol):
    """Contract for the isolated runtime implementation.

    Implementations must own exclusive sandbox lifecycle,
    verified resource enforcement, bounded capture,
    artifact validation and confirmed cleanup.

    A transport must never execute submission code
    outside the isolated runtime.
    """

    def prepare(
        self,
        *,
        adapter: LanguageAdapter,
        profile: ResourceProfile,
        source_code: str,
    ) -> PreparationResult:
        ...

    def run(
        self,
        *,
        adapter: LanguageAdapter,
        profile: ResourceProfile,
        input_data: str,
    ) -> ExecutionResult:
        ...

    def cleanup(self) -> None:
        ...


def _validate_text(
    value: str,
    *,
    maximum_bytes: int,
    field: str,
) -> None:
    if type(value) is not str:
        raise ValueError(f"Invalid {field}")

    try:
        size = len(value.encode("utf-8"))
    except UnicodeError:
        raise ValueError(
            f"Invalid UTF-8 {field}"
        ) from None

    if size > maximum_bytes:
        raise ValueError(f"{field} exceeds byte limit")


def _technical_execution_result() -> ExecutionResult:
    return ExecutionResult(
        status=ExecutionStatus.TECHNICAL_ERROR,
        stdout="",
        runtime_ms=None,
        wall_time_ms=None,
        memory_kib=None,
    )


class IsolateSandboxRunner(SandboxBackend):
    """Single-submission sandbox lifecycle coordinator."""

    def __init__(
        self,
        *,
        transport: RuntimeTransport,
    ) -> None:
        if transport is None:
            raise TypeError("Runtime transport is required")

        for method in ("prepare", "run", "cleanup"):
            if not callable(getattr(transport, method, None)):
                raise TypeError("Invalid runtime transport")

        self._transport = transport
        self._state = RunnerState.NEW
        self._adapter = None
        self._profile = None
        self._test_count = 0

    @property
    def state(self) -> RunnerState:
        return self._state

    def prepare(
        self,
        *,
        language: str,
        source_code: str,
        resource_profile: str,
    ) -> PreparationResult:
        if self._state is not RunnerState.NEW:
            raise RuntimeError(
                "Preparation requires NEW state"
            )

        profile = get_resource_profile(
            language,
            resource_profile,
        )

        adapter = get_language_adapter(language)

        _validate_text(
            source_code,
            maximum_bytes=profile.source_bytes,
            field="source_code",
        )

        self._adapter = adapter
        self._profile = profile

        # Fail closed unless preparation succeeds.
        self._state = RunnerState.FAILED

        try:
            result = self._transport.prepare(
                adapter=adapter,
                profile=profile,
                source_code=source_code,
            )
        except Exception:
            return PreparationResult(
                PreparationStatus.TECHNICAL_ERROR
            )

        if not isinstance(result, PreparationResult):
            return PreparationResult(
                PreparationStatus.TECHNICAL_ERROR
            )

        if result.status is PreparationStatus.SUCCESS:
            self._state = RunnerState.PREPARED

        return result

    def run(
        self,
        *,
        input_data: str,
    ) -> ExecutionResult:
        if self._state is not RunnerState.PREPARED:
            raise RuntimeError(
                "Execution requires PREPARED state"
            )

        adapter = self._adapter
        profile = self._profile

        if adapter is None or profile is None:
            self._state = RunnerState.FAILED
            return _technical_execution_result()

        if self._test_count >= profile.max_test_cases:
            raise RuntimeError("Test case limit exceeded")

        _validate_text(
            input_data,
            maximum_bytes=64 * 1024,
            field="input_data",
        )

        self._test_count += 1
        self._state = RunnerState.FAILED

        try:
            result = self._transport.run(
                adapter=adapter,
                profile=profile,
                input_data=input_data,
            )
        except Exception:
            return _technical_execution_result()

        if not isinstance(result, ExecutionResult):
            return _technical_execution_result()

        if result.status is not ExecutionStatus.TECHNICAL_ERROR:
            self._state = RunnerState.PREPARED

        return result

    def cleanup(self) -> None:
        if self._state is RunnerState.CLOSED:
            return

        if self._state is RunnerState.QUARANTINED:
            raise RuntimeError(
                "Sandbox session is quarantined"
            )

        # Never mark the session closed before
        # the transport confirms successful cleanup.
        self._state = RunnerState.QUARANTINED

        try:
            self._transport.cleanup()
        except Exception:
            raise RuntimeError(
                "Sandbox cleanup failed"
            ) from None

        self._adapter = None
        self._profile = None
        self._state = RunnerState.CLOSED
