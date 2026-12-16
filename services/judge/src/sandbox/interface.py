"""Internal sandbox backend interface.

This module defines an abstraction only.
It does not execute submissions or invoke native tools.
"""

from abc import ABC, abstractmethod

from execution.models import ExecutionResult, PreparationResult


class SandboxBackend(ABC):
    """Required interface for sandbox backend implementations."""

    @abstractmethod
    def prepare(
        self,
        *,
        language: str,
        source_code: str,
        resource_profile: str,
    ) -> PreparationResult:
        """Prepare a submission inside the sandbox."""
        raise NotImplementedError

    @abstractmethod
    def run(
        self,
        *,
        input_data: str,
    ) -> ExecutionResult:
        """Run one test case inside the sandbox."""
        raise NotImplementedError

    @abstractmethod
    def cleanup(self) -> None:
        """Release resources owned by the sandbox session."""
        raise NotImplementedError
