"""Real process lifecycle crash regression using isolated state."""

import os
import select
import signal
import subprocess
import sys

import pytest

from sandbox.lifecycle_guard import LifecycleError, LifecycleGuard


CHILD = """
import signal
import sys

from sandbox.lifecycle_guard import LifecycleGuard

guard = LifecycleGuard(
    lock_path=sys.argv[1],
    state_directory=sys.argv[2],
    lock_owner_uid=int(sys.argv[3]),
)

guard.acquire()
print("OWNED", flush=True)
signal.pause()
"""


def test_process_crash_persists_quarantine(tmp_path):
    lock = tmp_path / "lifecycle.lock"
    lock.touch(mode=0o600)

    state = tmp_path / "state"
    state.mkdir(mode=0o700)

    def make_guard():
        return LifecycleGuard(
            lock_path=lock,
            state_directory=state,
            lock_owner_uid=os.getuid(),
        )

    child = subprocess.Popen(
        [
            sys.executable,
            "-B",
            "-c",
            CHILD,
            str(lock),
            str(state),
            str(os.getuid()),
        ],
        stdout=subprocess.PIPE,
        text=True,
    )

    try:
        readable, _, _ = select.select(
            [child.stdout], [], [], 10
        )

        assert readable
        assert child.stdout.readline().strip() == "OWNED"
        assert (state / "active").is_file()

        with pytest.raises(LifecycleError):
            make_guard().acquire()

        assert not (state / "quarantine").exists()

        child.kill()

        assert child.wait(timeout=10) == -signal.SIGKILL
        assert (state / "active").is_file()

        with pytest.raises(LifecycleError):
            make_guard().acquire()

        assert (state / "quarantine").is_file()

        with pytest.raises(LifecycleError):
            make_guard().acquire()

        assert (state / "active").is_file()
        assert (state / "quarantine").is_file()

    finally:
        if child.poll() is None:
            child.kill()
            child.wait(timeout=10)

        child.stdout.close()
