"""Validated internal execution result models.

These models do not execute submissions or invoke a sandbox.
"""

from dataclasses import dataclass
from enum import Enum


class ExecutionStatus(str, Enum):
    """Internal execution statuses, not RC1 verdicts."""

    SUCCESS = "SUCCESS"
    TIME_LIMIT = "TIME_LIMIT"
    MEMORY_LIMIT = "MEMORY_LIMIT"
    OUTPUT_LIMIT = "OUTPUT_LIMIT"
    RUNTIME_ERROR = "RUNTIME_ERROR"
    TECHNICAL_ERROR = "TECHNICAL_ERROR"


def _validate_metric(
    name: str,
    value: int | None,
) -> None:
    """Validate a non-negative integer or an unavailable metric."""
    if value is None:
        return

    if type(value) is not int:
        raise TypeError(
            f"{name} must be an integer or None"
        )

    if value < 0:
        raise ValueError(
            f"{name} must not be negative"
        )


@dataclass(frozen=True, slots=True)
class ExecutionResult:
    """Validated internal result returned by a sandbox adapter."""

    status: ExecutionStatus
    stdout: str
    runtime_ms: int | None
    wall_time_ms: int | None
    memory_kib: int | None
    output_truncated: bool = False

    def __post_init__(self) -> None:
        if not isinstance(self.status, ExecutionStatus):
            raise TypeError(
                "status must be an ExecutionStatus"
            )

        if not isinstance(self.stdout, str):
            raise TypeError(
                "stdout must be a string"
            )

        if type(self.output_truncated) is not bool:
            raise TypeError(
                "output_truncated must be a boolean"
            )

        _validate_metric("runtime_ms", self.runtime_ms)
        _validate_metric("wall_time_ms", self.wall_time_ms)
        _validate_metric("memory_kib", self.memory_kib)


class PreparationStatus(str, Enum):
    """Internal compilation and preparation outcomes."""

    SUCCESS = "SUCCESS"
    COMPILE_ERROR = "COMPILE_ERROR"
    TECHNICAL_ERROR = "TECHNICAL_ERROR"


@dataclass(frozen=True, slots=True)
class PreparationResult:
    """Validated outcome of sandbox preparation."""

    status: PreparationStatus

    def __post_init__(self) -> None:
        if not isinstance(
            self.status,
            PreparationStatus,
        ):
            raise TypeError(
                "status must be a PreparationStatus"
            )
