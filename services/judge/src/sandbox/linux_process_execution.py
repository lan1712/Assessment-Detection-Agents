"""Bounded Isolate process execution.

Requires trusted filesystem paths, verified environment,
exclusive lifecycle ownership and verified quota.

This module does not establish those prerequisites.
No host execution fallback is provided.
"""

import os
import re
import stat
import subprocess
import tempfile
import time

from dataclasses import dataclass
from pathlib import Path

from sandbox.box_layout import BoxLayout
from sandbox.isolate_commands import IsolateCommands
from sandbox.fifo_capture import FifoCapture
from sandbox.bounded_execution_supervisor import (
    supervise_execution,
)
from sandbox.process_cancellation import cancel_and_reap


class LinuxProcessError(RuntimeError):
    pass


@dataclass(frozen=True, slots=True)
class ProcessEvidence:
    returncode: int
    metadata: bytes
    stdout: bytes
    stdout_overflow: bool
    stderr_overflow: bool
    capture_complete: bool


_ENV = {
    "PATH": "/usr/bin:/bin",
    "LANG": "C",
    "LC_ALL": "C",
}

_META_LIMIT = 16384

def _cancel(process):
    return cancel_and_reap(
        process,
        terminate_timeout=2,
        kill_timeout=3,
    )


def read_metadata(path):
    fd = None

    try:
        initial = os.lstat(path)

        if not stat.S_ISREG(initial.st_mode):
            raise LinuxProcessError("Invalid metadata type")

        fd = os.open(
            path,
            os.O_RDONLY
            | os.O_NOFOLLOW
            | os.O_NONBLOCK
            | os.O_CLOEXEC,
        )

        before = os.fstat(fd)

        if (
            not stat.S_ISREG(before.st_mode)
            or before.st_dev != initial.st_dev
            or before.st_ino != initial.st_ino
            or before.st_uid != os.geteuid()
            or before.st_nlink != 1
            or before.st_mode & 0o022
            or not 0 < before.st_size <= _META_LIMIT
        ):
            raise LinuxProcessError(
                "Invalid metadata attributes"
            )

        data = bytearray()

        while len(data) <= _META_LIMIT:
            chunk = os.read(
                fd,
                min(
                    4096,
                    _META_LIMIT + 1 - len(data),
                ),
            )

            if not chunk:
                break

            data.extend(chunk)

        after = os.fstat(fd)

        if (
            len(data) != before.st_size
            or len(data) > _META_LIMIT
            or after.st_size != before.st_size
            or after.st_mtime_ns != before.st_mtime_ns
            or after.st_ctime_ns != before.st_ctime_ns
            or after.st_nlink != 1
        ):
            raise LinuxProcessError(
                "Metadata changed during read"
            )

        return bytes(data)

    except OSError:
        raise LinuxProcessError(
            "Metadata read failed"
        ) from None

    finally:
        if fd is not None:
            os.close(fd)


def run_control(argv, *, box_id=0):
    commands = IsolateCommands(box_id=box_id)
    valid = argv == commands.cleanup()

    if (
        not valid
        and type(argv) is tuple
        and len(argv) == 5
        and all(type(arg) is str for arg in argv)
        and argv[:3] == commands.cleanup()[:3]
        and argv[-1] == "--init"
    ):
        valid = bool(re.fullmatch(
            r"--quota=[1-9][0-9]*,[1-9][0-9]*",
            argv[3],
        ))

    if not valid:
        raise LinuxProcessError(
            "Invalid Isolate control command"
        )

    try:
        process = subprocess.Popen(
            argv,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            shell=False,
            close_fds=True,
            cwd="/",
            env=dict(_ENV),
            umask=0o077,
        )
    except OSError:
        raise LinuxProcessError(
            "Isolate control launch failed"
        ) from None

    try:
        returncode = process.wait(timeout=10)

    except BaseException:
        _cancel(process)

        raise LinuxProcessError(
            "Isolate control wait failed"
        ) from None

    if returncode != 0:
        raise LinuxProcessError(
            "Isolate control failed"
        )


def execute_phase(
    *,
    adapter,
    profile,
    phase,
    stdin,
    metadata_path,
    capture_directory,
    box_id=0,
):
    layout = BoxLayout(box_id)
    if type(stdin) is not bytes or len(stdin) > 65536:
        raise LinuxProcessError("Invalid stdin")

    metadata_path = Path(metadata_path)
    capture_directory = Path(capture_directory)

    if box_id == 1 and (
        metadata_path != layout.metadata_path
        or capture_directory != layout.capture
    ):
        raise LinuxProcessError("Box path mismatch")
    if box_id == 0 and (
        metadata_path.is_relative_to(BoxLayout(1).runtime)
        or capture_directory.is_relative_to(BoxLayout(1).runtime)
    ):
        raise LinuxProcessError("Box path mismatch")
    if os.path.lexists(metadata_path):
        raise LinuxProcessError("Stale metadata")

    argv = IsolateCommands(box_id=box_id).execute(
        language=adapter.language,
        profile_name=profile.name,
        phase=phase,
        metadata_path=str(metadata_path),
        capture_directory=str(capture_directory),
    )

    limits = (
        profile.prepare
        if phase == "prepare"
        else profile.run
    )

    if limits.stdout_bytes != limits.stderr_bytes:
        raise LinuxProcessError(
            "Unsupported asymmetric output limits"
        )

    fifo_path = capture_directory / "stderr.fifo"

    with tempfile.TemporaryFile(
        mode="w+b",
        dir=metadata_path.parent,
    ) as input_file:

        input_file.write(stdin)
        input_file.seek(0)

        with FifoCapture(fifo_path) as fifo:
            process = subprocess.Popen(
                argv,
                stdin=input_file,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                shell=False,
                close_fds=True,
                cwd="/",
                env=dict(_ENV),
                umask=0o077,
            )

            try:
                fifo.watch(process.pid)

                result = supervise_execution(
                    process,
                    process.stdout.fileno(),
                    fifo.reader_fd,
                    limit=limits.stdout_bytes,
                    deadline=(
                        time.monotonic()
                        + limits.wall_seconds
                        + 5
                    ),
                    terminate_timeout=2,
                    kill_timeout=3,
                )

                overflow = (
                    result.capture.stdout_overflow
                    or result.capture.stderr_overflow
                )

                if overflow:
                    cancellation = result.cancellation

                    if (
                        cancellation is None
                        or cancellation.kill_sent
                        or type(cancellation.returncode) is not int
                        or cancellation.returncode != result.returncode
                    ):
                        raise LinuxProcessError(
                            "Unconfirmed overflow cancellation"
                        )

            except BaseException:
                _cancel(process)
                raise

            finally:
                process.stdout.close()

    metadata = read_metadata(metadata_path)

    return ProcessEvidence(
        returncode=result.returncode,
        metadata=metadata,
        stdout=result.capture.stdout,
        stdout_overflow=result.capture.stdout_overflow,
        stderr_overflow=result.capture.stderr_overflow,
        capture_complete=result.capture.complete,
    )
