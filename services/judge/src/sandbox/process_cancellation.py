"""Bounded cancellation of a caller-owned direct child process."""

import math
import subprocess

from dataclasses import dataclass


class ProcessCancellationError(RuntimeError):
    """Direct child cancellation or reaping could not be confirmed."""


@dataclass(frozen=True, slots=True)
class CancellationResult:
    returncode: int
    terminate_sent: bool
    kill_sent: bool


def _validate_timeout(value, name):
    if type(value) not in (int, float):
        raise ValueError(f"{name} must be numeric")

    try:
        finite = math.isfinite(value)
    except OverflowError:
        finite = False

    if not finite or value <= 0:
        raise ValueError(
            f"{name} must be finite and positive"
        )


def _validate_returncode(returncode):
    if type(returncode) is not int:
        raise ProcessCancellationError(
            "Invalid child return code"
        )

    return returncode


def cancel_and_reap(
    process: subprocess.Popen,
    *,
    terminate_timeout: float,
    kill_timeout: float,
) -> CancellationResult:
    """Cancel and reap a direct child using bounded waits.

    The caller must exclusively own the process lifecycle.

    Successful completion does not prove that descendants
    or sandbox resources have been cleaned up.
    """

    _validate_timeout(
        terminate_timeout,
        "terminate_timeout",
    )

    _validate_timeout(
        kill_timeout,
        "kill_timeout",
    )

    terminate_sent = False
    kill_sent = False

    try:
        returncode = process.poll()

        if returncode is not None:
            return CancellationResult(
                returncode=_validate_returncode(
                    returncode
                ),
                terminate_sent=False,
                kill_sent=False,
            )

        try:
            process.terminate()
            terminate_sent = True
        except ProcessLookupError:
            # The child may have exited concurrently.
            # A successful wait is still required.
            pass

        try:
            returncode = process.wait(
                timeout=terminate_timeout
            )
        except subprocess.TimeoutExpired:
            pass
        else:
            return CancellationResult(
                returncode=_validate_returncode(
                    returncode
                ),
                terminate_sent=terminate_sent,
                kill_sent=False,
            )

        try:
            process.kill()
            kill_sent = True
        except ProcessLookupError:
            # Do not treat ESRCH alone as reaping evidence.
            pass

        try:
            returncode = process.wait(
                timeout=kill_timeout
            )
        except subprocess.TimeoutExpired as exc:
            raise ProcessCancellationError(
                "Child reaping deadline exceeded"
            ) from exc

        return CancellationResult(
            returncode=_validate_returncode(
                returncode
            ),
            terminate_sent=terminate_sent,
            kill_sent=kill_sent,
        )

    except OSError as exc:
        raise ProcessCancellationError(
            "Child cancellation system error"
        ) from exc
