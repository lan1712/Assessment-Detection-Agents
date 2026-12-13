"""Supervise bounded capture and direct-child termination.

This module does not launch submissions, classify verdicts,
or establish sandbox cleanup.
"""

import math
import subprocess
import time

from dataclasses import dataclass

from sandbox.bounded_pipe_collector import (
    PipeCaptureResult,
    collect_pipes,
)

from sandbox.process_cancellation import (
    CancellationResult,
    ProcessCancellationError,
    cancel_and_reap,
)


class ExecutionSupervisionError(RuntimeError):
    """Execution supervision could not be completed safely."""


@dataclass(frozen=True, slots=True)
class SupervisedExecutionResult:
    capture: PipeCaptureResult
    returncode: int
    cancellation: CancellationResult | None


def _validate_number(value, name, *, positive=False):
    if type(value) not in (int, float):
        raise ValueError(f"{name} must be numeric")

    try:
        finite = math.isfinite(value)
    except OverflowError:
        finite = False

    if not finite:
        raise ValueError(f"{name} must be finite")

    if positive and value <= 0:
        raise ValueError(f"{name} must be positive")


def supervise_execution(
    process: subprocess.Popen,
    stdout_fd: int,
    stderr_fd: int,
    *,
    limit: int,
    deadline: float,
    terminate_timeout: float,
    kill_timeout: float,
) -> SupervisedExecutionResult:
    """Collect bounded output and confirm direct-child reaping.

    The caller exclusively owns the process and descriptors.

    Invalid configuration is rejected before lifecycle
    operations. The caller remains responsible for cleanup.

    Cancellation has a separate bounded wait budget.
    Successful return does not establish sandbox cleanup.
    """

    if type(limit) is not int or limit <= 0:
        raise ValueError(
            "limit must be a positive integer"
        )

    _validate_number(deadline, "deadline")

    _validate_number(
        terminate_timeout,
        "terminate_timeout",
        positive=True,
    )

    _validate_number(
        kill_timeout,
        "kill_timeout",
        positive=True,
    )

    if (
        type(stdout_fd) is not int
        or type(stderr_fd) is not int
        or stdout_fd < 0
        or stderr_fd < 0
        or stdout_fd == stderr_fd
    ):
        raise ValueError(
            "stream descriptors must be distinct "
            "nonnegative integers"
        )

    def cancel_child():
        try:
            return cancel_and_reap(
                process,
                terminate_timeout=terminate_timeout,
                kill_timeout=kill_timeout,
            )
        except ProcessCancellationError as exc:
            raise ExecutionSupervisionError(
                "Child cancellation or reaping failed"
            ) from exc

    try:
        capture = collect_pipes(
            stdout_fd,
            stderr_fd,
            limit=limit,
            deadline=deadline,
        )
    except Exception as exc:
        cancel_child()

        raise ExecutionSupervisionError(
            "Output collection failed"
        ) from exc

    if not isinstance(capture, PipeCaptureResult):
        cancel_child()

        raise ExecutionSupervisionError(
            "Invalid capture result"
        )

    overflow = (
        capture.stdout_overflow
        or capture.stderr_overflow
    )

    if (
        capture.complete
        and (overflow or capture.timed_out)
    ):
        cancel_child()

        raise ExecutionSupervisionError(
            "Inconsistent capture result"
        )

    if capture.timed_out:
        cancel_child()

        raise ExecutionSupervisionError(
            "Output collection deadline exceeded"
        )

    if overflow:
        cancellation = cancel_child()

        return SupervisedExecutionResult(
            capture=capture,
            returncode=cancellation.returncode,
            cancellation=cancellation,
        )

    if not capture.complete:
        cancel_child()

        raise ExecutionSupervisionError(
            "Output collection incomplete"
        )

    remaining = deadline - time.monotonic()

    if remaining <= 0:
        cancel_child()

        raise ExecutionSupervisionError(
            "Execution deadline exceeded after capture"
        )

    try:
        returncode = process.wait(
            timeout=remaining
        )
    except subprocess.TimeoutExpired as exc:
        cancel_child()

        raise ExecutionSupervisionError(
            "Child exit deadline exceeded"
        ) from exc
    except Exception as exc:
        cancel_child()

        raise ExecutionSupervisionError(
            "Child wait failed"
        ) from exc

    if type(returncode) is not int:
        cancel_child()

        raise ExecutionSupervisionError(
            "Invalid child return code"
        )

    return SupervisedExecutionResult(
        capture=capture,
        returncode=returncode,
        cancellation=None,
    )
