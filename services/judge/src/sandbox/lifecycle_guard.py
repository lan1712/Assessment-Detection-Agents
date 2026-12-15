"""Exclusive lifecycle ownership and persistent markers.

The caller must verify OS runtime prerequisites and
sandbox cleanup before releasing lifecycle ownership.

No automatic recovery of stale sessions is allowed.
"""

import fcntl
import os
import stat

from pathlib import Path


class LifecycleError(RuntimeError):
    pass


class LifecycleGuard:
    def __init__(
        self,
        *,
        lock_path,
        state_directory,
        lock_owner_uid=0,
    ):
        self._lock_path = Path(lock_path)
        self._state_directory = Path(state_directory)
        self._lock_owner_uid = lock_owner_uid

        self._fd = None
        self._directory_fd = None

    def _close(self):
        if self._directory_fd is not None:
            os.close(self._directory_fd)
            self._directory_fd = None

        if self._fd is not None:
            os.close(self._fd)
            self._fd = None

    def _exists(self, name):
        try:
            os.stat(
                name,
                dir_fd=self._directory_fd,
                follow_symlinks=False,
            )
            return True
        except FileNotFoundError:
            return False

    def _persist(self, name):
        fd = os.open(
            name,
            os.O_WRONLY
            | os.O_CREAT
            | os.O_EXCL
            | os.O_NOFOLLOW
            | os.O_CLOEXEC,
            0o600,
            dir_fd=self._directory_fd,
        )

        try:
            payload = b"judge-runtime-state-v1\n"

            if os.write(fd, payload) != len(payload):
                raise LifecycleError("Incomplete state write")

            os.fsync(fd)

        finally:
            os.close(fd)

        os.fsync(self._directory_fd)

    def _persist_quarantine(self):
        if not self._exists("quarantine"):
            self._persist("quarantine")

    def acquire(self):
        if self._fd is not None:
            raise LifecycleError("Lifecycle already owned")

        try:
            self._fd = os.open(
                self._lock_path,
                os.O_RDWR
                | os.O_NOFOLLOW
                | os.O_NONBLOCK
                | os.O_CLOEXEC,
            )

            info = os.fstat(self._fd)

            if (
                not stat.S_ISREG(info.st_mode)
                or info.st_uid != self._lock_owner_uid
                or info.st_nlink != 1
                or info.st_mode & 0o007
            ):
                raise LifecycleError("Invalid lifecycle lock")

            fcntl.flock(
                self._fd,
                fcntl.LOCK_EX | fcntl.LOCK_NB,
            )

            self._directory_fd = os.open(
                self._state_directory,
                os.O_RDONLY
                | os.O_DIRECTORY
                | os.O_NOFOLLOW
                | os.O_CLOEXEC,
            )

            directory = os.fstat(self._directory_fd)

            if (
                directory.st_uid != os.getuid()
                or stat.S_IMODE(directory.st_mode) != 0o700
            ):
                raise LifecycleError("Invalid state directory")

            if self._exists("quarantine"):
                raise LifecycleError("Runtime quarantined")

            if self._exists("active"):
                self._persist_quarantine()
                raise LifecycleError("Stale runtime session")

            self._persist("active")

        except Exception:
            self._close()

            raise LifecycleError(
                "Lifecycle acquisition rejected"
            ) from None

    def quarantine(self):
        if self._fd is None:
            raise LifecycleError("Lifecycle not owned")

        try:
            self._persist_quarantine()

        except Exception:
            # Retain ownership if durable quarantine
            # cannot be confirmed.
            raise LifecycleError(
                "Quarantine persistence failed"
            ) from None

        self._close()

    def release(self):
        if self._fd is None:
            raise LifecycleError("Lifecycle not owned")

        try:
            if (
                self._exists("quarantine")
                or not self._exists("active")
            ):
                raise LifecycleError("Invalid release state")

            os.unlink(
                "active",
                dir_fd=self._directory_fd,
            )

            os.fsync(self._directory_fd)

        except Exception:
            self.quarantine()

            raise LifecycleError(
                "Lifecycle release rejected"
            ) from None

        self._close()
