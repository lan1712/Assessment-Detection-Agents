import os

import pytest

from sandbox.lifecycle_guard import (
    LifecycleGuard,
    LifecycleError,
)


@pytest.fixture
def resources(tmp_path):
    lock = tmp_path / "lifecycle.lock"
    lock.touch(mode=0o600)

    state = tmp_path / "state"
    state.mkdir(mode=0o700)

    return lock, state


def guard(resources):
    lock, state = resources

    return LifecycleGuard(
        lock_path=lock,
        state_directory=state,
        lock_owner_uid=os.getuid(),
    )


def test_acquire_release(resources):
    instance = guard(resources)

    instance.acquire()

    assert (resources[1] / "active").is_file()

    instance.release()

    assert not (resources[1] / "active").exists()


def test_concurrent_owner_rejected(resources):
    first = guard(resources)
    second = guard(resources)

    first.acquire()

    try:
        with pytest.raises(LifecycleError):
            second.acquire()
    finally:
        first.release()

    second.acquire()
    second.release()


def test_quarantine_persists(resources):
    first = guard(resources)

    first.acquire()
    first.quarantine()

    assert (resources[1] / "quarantine").is_file()
    assert (resources[1] / "active").is_file()

    with pytest.raises(LifecycleError):
        guard(resources).acquire()


def test_stale_active_marker_blocks_runtime(resources):
    (resources[1] / "active").write_bytes(b"stale")

    with pytest.raises(LifecycleError):
        guard(resources).acquire()

    assert (resources[1] / "quarantine").is_file()


def test_existing_quarantine_blocks_runtime(resources):
    (resources[1] / "quarantine").write_bytes(b"blocked")

    with pytest.raises(LifecycleError):
        guard(resources).acquire()


def test_double_acquire_rejected(resources):
    instance = guard(resources)
    instance.acquire()

    try:
        with pytest.raises(LifecycleError):
            instance.acquire()
    finally:
        instance.release()


def test_release_without_acquire_rejected(resources):
    with pytest.raises(LifecycleError):
        guard(resources).release()


def test_missing_lock_rejected(resources):
    resources[0].unlink()

    with pytest.raises(LifecycleError):
        guard(resources).acquire()


def test_symlink_lock_rejected(resources):
    lock, state = resources

    lock.unlink()
    target = state / "target"
    target.touch()

    lock.symlink_to(target)

    with pytest.raises(LifecycleError):
        guard(resources).acquire()


def test_hardlinked_lock_rejected(resources):
    os.link(
        resources[0],
        resources[1] / "duplicate",
    )

    with pytest.raises(LifecycleError):
        guard(resources).acquire()


def test_insecure_state_directory_rejected(resources):
    resources[1].chmod(0o777)

    with pytest.raises(LifecycleError):
        guard(resources).acquire()


def test_symlink_active_marker_blocks_runtime(resources):
    (resources[1] / "active").symlink_to(
        resources[1] / "missing"
    )

    with pytest.raises(LifecycleError):
        guard(resources).acquire()


def test_missing_active_marker_blocks_release(resources):
    instance = guard(resources)

    instance.acquire()

    (resources[1] / "active").unlink()

    with pytest.raises(LifecycleError):
        instance.release()

    assert (resources[1] / "quarantine").exists()


def test_quarantine_without_ownership_rejected(resources):
    with pytest.raises(LifecycleError):
        guard(resources).quarantine()


def test_wrong_lock_owner_rejected(resources):
    instance = LifecycleGuard(
        lock_path=resources[0],
        state_directory=resources[1],
        lock_owner_uid=os.getuid() + 1,
    )

    with pytest.raises(LifecycleError):
        instance.acquire()
