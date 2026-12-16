"""Internal academic verdict classification.

Execution statuses must originate from a validated sandbox adapter.
Technical failures must not become academic verdicts.
"""

from enum import Enum

from execution.comparator import outputs_match
from execution.models import ExecutionResult, ExecutionStatus


class TestVerdict(str, Enum):
    """Academic verdicts for individual test cases."""

    AC = "AC"
    WA = "WA"
    TLE = "TLE"
    MLE = "MLE"
    RE = "RE"
    OLE = "OLE"
    NOT_RUN = "NOT_RUN"


class JudgeTechnicalError(RuntimeError):
    """Judge infrastructure or execution evidence failure."""

    def __init__(self, message, *, retryable=False):
        super().__init__(message)
        self.retryable = retryable is True


_FAILURE_VERDICTS = {
    ExecutionStatus.TIME_LIMIT: TestVerdict.TLE,
    ExecutionStatus.MEMORY_LIMIT: TestVerdict.MLE,
    ExecutionStatus.RUNTIME_ERROR: TestVerdict.RE,
    ExecutionStatus.OUTPUT_LIMIT: TestVerdict.OLE,
}


def classify_execution(
    result: ExecutionResult,
    *,
    expected_output: str,
) -> TestVerdict:
    """Classify one validated execution result."""

    if not isinstance(result, ExecutionResult):
        raise TypeError(
            "result must be an ExecutionResult"
        )

    if not isinstance(expected_output, str):
        raise TypeError(
            "expected_output must be a string"
        )

    if result.status is ExecutionStatus.TECHNICAL_ERROR:
        raise JudgeTechnicalError(
            "Sandbox execution failed"
        )

    if any(
        metric is None
        for metric in (
            result.runtime_ms,
            result.wall_time_ms,
            result.memory_kib,
        )
    ):
        raise JudgeTechnicalError(
            "Execution metrics are incomplete"
        )

    if (
        result.output_truncated
        and result.status is not ExecutionStatus.OUTPUT_LIMIT
    ):
        raise JudgeTechnicalError(
            "Execution output truncation is ambiguous"
        )

    if result.status is ExecutionStatus.SUCCESS:
        if outputs_match(
            result.stdout,
            expected_output,
            output_truncated=result.output_truncated,
        ):
            return TestVerdict.AC

        return TestVerdict.WA

    verdict = _FAILURE_VERDICTS.get(result.status)

    if verdict is None:
        raise JudgeTechnicalError(
            "Unsupported execution status"
        )

    return verdict
