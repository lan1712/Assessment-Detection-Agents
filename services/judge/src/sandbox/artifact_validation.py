"""Bounded artifact extraction.

Caller must own the exclusive sandbox lifecycle,
verify an empty cgroup, and provide a trusted parent
directory before reading the artifact.

This module never executes an artifact.
"""

import os
import stat


class ArtifactError(RuntimeError):
    pass


class ArtifactSizeError(ArtifactError):
    """Regular artifact exceeds the configured size limit."""


def read_artifact(
    path,
    *,
    maximum_bytes: int,
    expected_uid: int,
) -> bytes:
    if (
        type(maximum_bytes) is not int
        or not 0 < maximum_bytes <= 16 * 1024 * 1024
    ):
        raise ValueError("Invalid artifact size limit")

    if type(expected_uid) is not int or expected_uid < 0:
        raise ValueError("Invalid artifact owner")

    fd = None

    try:
        # Inspect without opening a special file for I/O.
        initial = os.lstat(path)

        if not stat.S_ISREG(initial.st_mode):
            raise ArtifactError("Artifact is not regular")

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
            or before.st_uid != expected_uid
            or before.st_nlink != 1
            or before.st_size <= 0
            or not before.st_mode & stat.S_IXUSR
            or before.st_mode & (
                stat.S_ISUID | stat.S_ISGID
            )
        ):
            raise ArtifactError("Invalid artifact attributes")

        if before.st_size > maximum_bytes:
            raise ArtifactSizeError("Artifact exceeds size limit")

        data = bytearray()

        while len(data) <= maximum_bytes:
            chunk = os.read(
                fd,
                min(65536, maximum_bytes + 1 - len(data)),
            )

            if not chunk:
                break

            data.extend(chunk)

        after = os.fstat(fd)

        if (
            len(data) != before.st_size
            or len(data) > maximum_bytes
            or after.st_size != before.st_size
            or after.st_mtime_ns != before.st_mtime_ns
            or after.st_ctime_ns != before.st_ctime_ns
            or after.st_nlink != 1
        ):
            raise ArtifactError("Artifact changed during read")

        return bytes(data)

    except OSError:
        raise ArtifactError("Artifact extraction failed") from None

    finally:
        if fd is not None:
            os.close(fd)
