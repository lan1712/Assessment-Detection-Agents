"""Bounded collection of two caller-owned pipe descriptors."""

import math
import os
import selectors
import time

from dataclasses import dataclass

from sandbox.bounded_output_buffer import BoundedOutputBuffer

READ_CHUNK = 64 * 1024


@dataclass(frozen=True, slots=True)
class PipeCaptureResult:
    stdout: bytes
    stderr: bytes
    stdout_overflow: bool
    stderr_overflow: bool
    timed_out: bool
    complete: bool


def collect_pipes(
    stdout_fd: int,
    stderr_fd: int,
    *,
    limit: int,
    deadline: float,
) -> PipeCaptureResult:
    """Collect until EOF, first overflow, or absolute deadline."""

    if stdout_fd == stderr_fd:
        raise ValueError("stream descriptors must differ")

    if not math.isfinite(deadline):
        raise ValueError("deadline must be finite")

    stdout = BoundedOutputBuffer(limit)
    stderr = BoundedOutputBuffer(limit)

    buffers = {
        stdout_fd: stdout,
        stderr_fd: stderr,
    }

    original_modes = {
        fd: os.get_blocking(fd)
        for fd in buffers
    }

    timed_out = False
    complete = False

    try:
        with selectors.DefaultSelector() as selector:
            for fd, buffer in buffers.items():
                os.set_blocking(fd, False)

                selector.register(
                    fd,
                    selectors.EVENT_READ,
                    buffer,
                )

            while selector.get_map():
                remaining = deadline - time.monotonic()

                if remaining <= 0:
                    timed_out = True
                    break

                events = selector.select(remaining)

                if not events:
                    continue

                for key, _ in events:
                    if time.monotonic() >= deadline:
                        timed_out = True
                        break

                    try:
                        chunk = os.read(key.fd, READ_CHUNK)
                    except BlockingIOError:
                        continue

                    if not chunk:
                        selector.unregister(key.fd)
                        continue

                    key.data.feed(chunk)

                    if key.data.overflow:
                        break

                if (
                    timed_out
                    or stdout.overflow
                    or stderr.overflow
                ):
                    break

            complete = (
                not selector.get_map()
                and not timed_out
                and not stdout.overflow
                and not stderr.overflow
            )

    finally:
        for fd, blocking in original_modes.items():
            os.set_blocking(fd, blocking)

    return PipeCaptureResult(
        stdout=stdout.data,
        stderr=stderr.data,
        stdout_overflow=stdout.overflow,
        stderr_overflow=stderr.overflow,
        timed_out=timed_out,
        complete=complete,
    )
