"""Protected FIFO capture lifecycle.

The caller owns the exclusive runtime lock,
validates directory ownership and supervises
the direct child.

This module never executes a submission.
"""

import os
import select
import stat
import threading


class FifoCaptureError(RuntimeError):
    pass


class FifoCapture:
    def __init__(self, path):
        self._path = path
        self._reader = None
        self._anchor = None
        self._pidfd = None
        self._thread = None
        self._stop = threading.Event()
        self._mutex = threading.Lock()
        self._watch_error = False

    @property
    def reader_fd(self):
        if self._reader is None:
            raise FifoCaptureError("FIFO not open")

        return self._reader

    def _close_anchor(self):
        with self._mutex:
            if self._anchor is not None:
                os.close(self._anchor)
                self._anchor = None

    def __enter__(self):
        if self._reader is not None:
            raise FifoCaptureError("FIFO already open")

        flags = (
            os.O_NONBLOCK
            | os.O_NOFOLLOW
            | os.O_CLOEXEC
        )

        try:
            initial = os.lstat(self._path)

            if not stat.S_ISFIFO(initial.st_mode):
                raise FifoCaptureError("Invalid FIFO")

            self._reader = os.open(
                self._path,
                os.O_RDONLY | flags,
            )

            self._anchor = os.open(
                self._path,
                os.O_WRONLY | flags,
            )

            for fd in (self._reader, self._anchor):
                info = os.fstat(fd)

                if (
                    not stat.S_ISFIFO(info.st_mode)
                    or info.st_dev != initial.st_dev
                    or info.st_ino != initial.st_ino
                    or info.st_nlink != 1
                ):
                    raise FifoCaptureError(
                        "FIFO identity mismatch"
                    )

            return self

        except Exception:
            self._close_anchor()

            if self._reader is not None:
                os.close(self._reader)
                self._reader = None

            raise FifoCaptureError(
                "FIFO initialization failed"
            ) from None

    def _watch(self):
        try:
            poller = select.poll()

            poller.register(
                self._pidfd,
                select.POLLIN,
            )

            while not self._stop.is_set():
                events = poller.poll(50)

                if not events:
                    continue

                for _, event in events:
                    if event & select.POLLIN:
                        self._close_anchor()
                        return

                    if event & (
                        select.POLLERR
                        | select.POLLNVAL
                        | select.POLLHUP
                    ):
                        raise FifoCaptureError(
                            "Process monitoring failed"
                        )

        except Exception:
            self._watch_error = True

    def watch(self, pid):
        if (
            type(pid) is not int
            or pid <= 0
            or self._reader is None
            or self._thread is not None
        ):
            raise FifoCaptureError(
                "Invalid process monitoring state"
            )

        try:
            self._pidfd = os.pidfd_open(pid, 0)

            self._thread = threading.Thread(
                target=self._watch,
                daemon=True,
            )

            self._thread.start()

        except Exception:
            if self._pidfd is not None:
                os.close(self._pidfd)
                self._pidfd = None

            self._thread = None

            raise FifoCaptureError(
                "Process monitoring unavailable"
            ) from None

    def __exit__(self, exc_type, exc, traceback):
        self._stop.set()

        if self._thread is not None:
            self._thread.join(timeout=1)

            if self._thread.is_alive():
                raise FifoCaptureError(
                    "Process monitor did not stop"
                )

        self._close_anchor()

        if self._pidfd is not None:
            os.close(self._pidfd)
            self._pidfd = None

        if self._reader is not None:
            os.close(self._reader)
            self._reader = None

        if self._watch_error:
            raise FifoCaptureError(
                "Process monitoring failed"
            )

        return False
