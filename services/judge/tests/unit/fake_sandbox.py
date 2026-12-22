"""Test-only synthetic sandbox backend.

Returns preconfigured results without executing source code.
Never use this backend as a production fallback.
"""

from collections import deque
from collections.abc import Iterable
from enum import Enum

from execution.models import (
    ExecutionResult,
    ExecutionStatus,
    PreparationResult,
    PreparationStatus,
)
from sandbox.interface import SandboxBackend


class SandboxState(str, Enum):
    """Lifecycle states for the synthetic backend."""

    NEW = "NEW"
    PREPARED = "PREPARED"
    FAILED = "FAILED"
    CLOSED = "CLOSED"


class FakeSandbox(SandboxBackend):
    """Deterministic backend for synthetic lifecycle tests."""

    def __init__(
        self,
        *,
        prepare_result: PreparationResult,
        run_results: Iterable[ExecutionResult],
    ) -> None:
        if not isinstance(prepare_result, PreparationResult):
            raise TypeError(
                "prepare_result must be a PreparationResult"
            )

        results = deque(run_results)

        if any(
            not isinstance(result, ExecutionResult)
            for result in results
        ):
            raise TypeError(
                "run_results must contain ExecutionResult objects"
            )

        self._prepare_result = prepare_result
        self._run_results = results
        self._state = SandboxState.NEW

    def prepare(
        self,
        *,
        language: str,
        source_code: str,
        resource_profile: str,
    ) -> PreparationResult:
        if self._state is not SandboxState.NEW:
            raise RuntimeError(
                "Sandbox preparation requires NEW state"
            )

        if (
            self._prepare_result.status
            is PreparationStatus.SUCCESS
        ):
            self._state = SandboxState.PREPARED
        else:
            self._state = SandboxState.FAILED

        return self._prepare_result

    def run(
        self,
        *,
        input_data: str,
    ) -> ExecutionResult:
        if self._state is not SandboxState.PREPARED:
            raise RuntimeError(
                "Sandbox execution requires PREPARED state"
            )

        if not self._run_results:
            raise RuntimeError(
                "No synthetic execution results remaining"
            )

        result = self._run_results.popleft()

        if result.status is ExecutionStatus.TECHNICAL_ERROR:
            self._state = SandboxState.FAILED

        return result

    def cleanup(self) -> None:
        self._run_results.clear()
        self._state = SandboxState.CLOSED
