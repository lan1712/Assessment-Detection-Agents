"""Conservative mapping of trusted Isolate evidence.

This module does not launch processes or establish
that supplied evidence is authentic.

The transport must confirm cleanup and provide
protected metadata and bounded output.
"""

from execution.models import (
    ExecutionResult,
    ExecutionStatus,
)
from sandbox.isolate_metadata import (
    MetadataError,
    parse_metadata,
)


def _technical():
    return ExecutionResult(
        status=ExecutionStatus.TECHNICAL_ERROR,
        stdout="",
        runtime_ms=None,
        wall_time_ms=None,
        memory_kib=None,
    )


def classify_runtime(
    *,
    returncode: int,
    metadata: bytes,
    stdout: bytes,
    stdout_overflow: bool,
    stderr_overflow: bool,
    capture_complete: bool,
    cleanup_confirmed: bool,
) -> ExecutionResult:

    flags = (
        stdout_overflow,
        stderr_overflow,
        capture_complete,
        cleanup_confirmed,
    )

    if any(type(flag) is not bool for flag in flags):
        return _technical()

    if not cleanup_confirmed:
        return _technical()

    if type(returncode) is not int:
        return _technical()

    if returncode not in (0, 1):
        return _technical()

    if type(stdout) is not bytes:
        return _technical()

    if len(stdout) > 1024 * 1024:
        return _technical()

    try:
        meta = parse_metadata(metadata)
    except MetadataError:
        return _technical()

    if meta.status == "XX":
        return _technical()

    if any(
        value is None
        for value in (
            meta.runtime_ms,
            meta.wall_time_ms,
            meta.memory_kib,
        )
    ):
        return _technical()

    overflow = stdout_overflow or stderr_overflow

    # Conflicting resource evidence requires an
    # approved precedence policy before classification.
    resource_events = sum((
        overflow,
        meta.oom_killed,
        meta.status == "TO",
    ))

    if resource_events > 1:
        return _technical()

    if not capture_complete and not overflow:
        return _technical()

    if overflow:
        natural_exit = (
            returncode == 0
            and meta.status is None
            and meta.exitcode == 0
            and meta.exitsig is None
            and not meta.killed
        )

        signal_exit = (
            returncode == 1
            and meta.status == "SG"
            and meta.exitsig is not None
        )

        if not (natural_exit or signal_exit):
            return _technical()

        status = ExecutionStatus.OUTPUT_LIMIT

    elif meta.oom_killed:
        if returncode != 1 or meta.status != "SG":
            return _technical()

        status = ExecutionStatus.MEMORY_LIMIT

    elif meta.status == "TO":
        if returncode != 1:
            return _technical()

        status = ExecutionStatus.TIME_LIMIT

    elif meta.status == "RE":
        if (
            returncode != 1
            or meta.exitcode is None
            or meta.exitcode == 0
        ):
            return _technical()

        status = ExecutionStatus.RUNTIME_ERROR

    elif meta.status == "SG":
        if (
            returncode != 1
            or meta.exitsig is None
            or meta.killed
        ):
            return _technical()

        status = ExecutionStatus.RUNTIME_ERROR

    elif (
        returncode == 0
        and meta.status is None
        and meta.exitcode == 0
        and not meta.killed
    ):
        status = ExecutionStatus.SUCCESS

    else:
        return _technical()

    try:
        text = stdout.decode("utf-8")
    except UnicodeError:
        if overflow:
            text = ""
        else:
            return _technical()

    return ExecutionResult(
        status=status,
        stdout=text,
        runtime_ms=meta.runtime_ms,
        wall_time_ms=meta.wall_time_ms,
        memory_kib=meta.memory_kib,
        output_truncated=overflow,
    )
