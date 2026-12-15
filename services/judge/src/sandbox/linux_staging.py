"""Filesystem staging and lifecycle checks.

Requires verified trusted ancestors, dedicated sandbox
ownership and an exclusive lifecycle lock.

No submission execution is performed here.
"""

import os
import stat

from pathlib import Path


class StagingError(RuntimeError):
    pass


_ALLOWED_FILES = {
    "main.cpp",
    "main.py",
    "main",
}


def verify_absent(path):
    try:
        os.lstat(path)
    except FileNotFoundError:
        return
    except OSError:
        raise StagingError(
            "Path inspection failed"
        ) from None

    raise StagingError("Unexpected existing path")


def verify_directory(path, *, uid, mode):
    try:
        info = os.lstat(path)

        if (
            not stat.S_ISDIR(info.st_mode)
            or info.st_uid != uid
            or stat.S_IMODE(info.st_mode) != mode
        ):
            raise StagingError(
                "Invalid directory attributes"
            )

        return info

    except OSError:
        raise StagingError(
            "Directory inspection failed"
        ) from None


def stage_file(
    directory,
    name,
    data,
    *,
    executable,
    maximum_bytes,
):
    if (
        type(name) is not str
        or name not in _ALLOWED_FILES
        or type(data) is not bytes
        or type(executable) is not bool
        or executable != (name == "main")
        or type(maximum_bytes) is not int
        or not 0 < maximum_bytes <= 16777216
        or len(data) > maximum_bytes
        or (executable and not data)
    ):
        raise StagingError(
            "Invalid staging parameters"
        )

    directory_fd = None
    file_fd = None

    try:
        initial = verify_directory(
            directory,
            uid=os.geteuid(),
            mode=0o700,
        )

        directory_fd = os.open(
            directory,
            os.O_RDONLY
            | os.O_DIRECTORY
            | os.O_NOFOLLOW
            | os.O_CLOEXEC,
        )

        actual = os.fstat(directory_fd)

        if (
            actual.st_dev != initial.st_dev
            or actual.st_ino != initial.st_ino
            or actual.st_uid != os.geteuid()
            or stat.S_IMODE(actual.st_mode) != 0o700
        ):
            raise StagingError(
                "Directory identity mismatch"
            )

        mode = 0o700 if executable else 0o600

        file_fd = os.open(
            name,
            os.O_WRONLY
            | os.O_CREAT
            | os.O_EXCL
            | os.O_NOFOLLOW
            | os.O_CLOEXEC,
            mode,
            dir_fd=directory_fd,
        )

        os.fchmod(file_fd, mode)

        remaining = memoryview(data)

        while remaining:
            written = os.write(
                file_fd, remaining
            )

            if written <= 0:
                raise StagingError(
                    "Incomplete staging write"
                )

            remaining = remaining[written:]

        info = os.fstat(file_fd)

        if (
            not stat.S_ISREG(info.st_mode)
            or info.st_uid != os.geteuid()
            or info.st_nlink != 1
            or info.st_size != len(data)
            or stat.S_IMODE(info.st_mode) != mode
        ):
            raise StagingError(
                "Invalid staged file"
            )

    except OSError:
        raise StagingError(
            "File staging failed"
        ) from None

    finally:
        if file_fd is not None:
            os.close(file_fd)

        if directory_fd is not None:
            os.close(directory_fd)


def _read_control_file(path):
    fd = None

    try:
        fd = os.open(
            path,
            os.O_RDONLY
            | os.O_NOFOLLOW
            | os.O_NONBLOCK
            | os.O_CLOEXEC,
        )

        if not stat.S_ISREG(
            os.fstat(fd).st_mode
        ):
            raise StagingError(
                "Invalid control file"
            )

        data = bytearray()

        while len(data) <= 4096:
            chunk = os.read(
                fd,
                min(1024, 4097 - len(data)),
            )

            if not chunk:
                break

            data.extend(chunk)

        if len(data) > 4096:
            raise StagingError(
                "Control file oversized"
            )

        return data.decode("ascii")

    except (OSError, UnicodeError):
        raise StagingError(
            "Control file read failed"
        ) from None

    finally:
        if fd is not None:
            os.close(fd)


def verify_empty_cgroup(directory):
    directory = Path(directory)

    try:
        info = os.lstat(directory)

        if not stat.S_ISDIR(info.st_mode):
            raise StagingError(
                "Invalid cgroup directory"
            )

        events = _read_control_file(
            directory / "cgroup.events"
        )

        values = {}

        for line in events.splitlines():
            fields = line.split()

            if (
                len(fields) != 2
                or fields[0] in values
            ):
                raise StagingError(
                    "Invalid cgroup events"
                )

            values[fields[0]] = fields[1]

        if values.get("populated") != "0":
            raise StagingError(
                "Cgroup is not empty"
            )

        procs = _read_control_file(
            directory / "cgroup.procs"
        )

        if procs.strip():
            raise StagingError(
                "Cgroup contains processes"
            )

    except OSError:
        raise StagingError(
            "Cgroup inspection failed"
        ) from None
