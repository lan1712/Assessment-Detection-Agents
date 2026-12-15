import os
import subprocess
import sys
import time

import pytest

from sandbox.fifo_capture import (
    FifoCapture,
    FifoCaptureError,
)


@pytest.fixture
def fifo(tmp_path):
    path = tmp_path / "stderr.fifo"
    os.mkfifo(path, 0o600)
    return path


def test_anchor_prevents_premature_eof(fifo):
    with FifoCapture(fifo) as capture:
        with pytest.raises(BlockingIOError):
            os.read(capture.reader_fd, 4096)


def test_payload_preserved(fifo):
    with FifoCapture(fifo) as capture:
        writer = os.open(
            fifo,
            os.O_WRONLY | os.O_NONBLOCK,
        )

        try:
            os.write(writer, b"synthetic-output")
        finally:
            os.close(writer)

        assert os.read(
            capture.reader_fd, 4096
        ) == b"synthetic-output"


def test_regular_file_rejected(tmp_path):
    path = tmp_path / "regular"
    path.touch()

    with pytest.raises(FifoCaptureError):
        with FifoCapture(path):
            pass


def test_symlink_rejected(tmp_path, fifo):
    path = tmp_path / "link"
    path.symlink_to(fifo)

    with pytest.raises(FifoCaptureError):
        with FifoCapture(path):
            pass


def test_missing_fifo_rejected(tmp_path):
    with pytest.raises(FifoCaptureError):
        with FifoCapture(tmp_path / "missing"):
            pass


def test_manager_exit_releases_anchor(fifo):
    with FifoCapture(fifo) as capture:
        process = subprocess.Popen(
            [
                sys.executable,
                "-I",
                "-B",
                "-c",
                "pass",
            ],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
        )

        try:
            capture.watch(process.pid)

            deadline = time.monotonic() + 5

            while True:
                try:
                    assert os.read(
                        capture.reader_fd, 4096
                    ) == b""
                    break
                except BlockingIOError:
                    assert time.monotonic() < deadline
                    time.sleep(0.01)

            assert process.wait(timeout=2) == 0

        finally:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=2)


def test_invalid_pid_rejected(fifo):
    with FifoCapture(fifo) as capture:
        for pid in (0, -1, True, "1"):
            with pytest.raises(FifoCaptureError):
                capture.watch(pid)


def test_descriptor_closed_after_context(fifo):
    with FifoCapture(fifo) as capture:
        fd = capture.reader_fd

    with pytest.raises(OSError):
        os.fstat(fd)


def test_fifo_not_removed_after_context(fifo):
    with FifoCapture(fifo):
        pass

    assert fifo.is_fifo()
