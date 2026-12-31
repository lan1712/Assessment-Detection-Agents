"""Trusted offline recovery adapter; no HTTP endpoint and no cleanup fallback.

Only an already-clean native box can be reconciled here. Residual cgroup,
metadata or quota usage blocks release. Known stale lifecycle markers can be
cleared explicitly under the lifecycle lock. The operator
must stop the IDE process before acquiring the ledger owner lock.
"""
from contextlib import contextmanager
import fcntl
import logging
import os
import stat

from sandbox.box_layout import BoxLayout


@contextmanager
def _locked_lifecycle(box_id, verifier):
    layout = BoxLayout(box_id)
    if type(getattr(verifier, "box_id", None)) is not int or verifier.box_id != box_id:
        raise ValueError("Recovery verifier box mismatch")
    fd = os.open(layout.lifecycle_lock, os.O_RDWR | os.O_NOFOLLOW |
                 os.O_NONBLOCK | os.O_CLOEXEC)
    try:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != 0
                or info.st_gid != 986 or stat.S_IMODE(info.st_mode) != 0o660
                or info.st_nlink != 1):
            raise ValueError("Invalid recovery lifecycle lock")
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield layout
    finally:
        os.close(fd)


@contextmanager
def verified_clean_box(box_id, verifier):
    with _locked_lifecycle(box_id, verifier):
        if verifier.verify_pool_idle() is not True:
            raise RuntimeError("Native recovery cleanup not confirmed")
        yield True


_MARKER = b"judge-runtime-state-v1\n"
_LOG = logging.getLogger(__name__)


def _validate_markers(directory):
    names = sorted(os.listdir(directory))
    if not set(names) <= {"active", "quarantine"}:
        raise RuntimeError("Unexpected lifecycle state entry")
    for name in names:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK |
                     os.O_CLOEXEC, dir_fd=directory)
        try:
            info = os.fstat(fd)
            if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid()
                    or info.st_gid != os.getegid() or info.st_nlink != 1
                    or stat.S_IMODE(info.st_mode) != 0o600
                    or info.st_size != len(_MARKER)
                    or os.read(fd, len(_MARKER) + 1) != _MARKER):
                raise RuntimeError("Invalid lifecycle marker")
        finally:
            os.close(fd)
    return names


def _quarantine(directory):
    try:
        fd = os.open("quarantine", os.O_WRONLY | os.O_CREAT | os.O_EXCL |
                     os.O_NOFOLLOW | os.O_CLOEXEC, 0o600, dir_fd=directory)
    except FileExistsError:
        # Existing marker must be valid before treating it as durable.
        _validate_markers(directory)
    else:
        try:
            if os.write(fd, _MARKER) != len(_MARKER):
                raise OSError("Incomplete quarantine write")
            os.fsync(fd)
        finally:
            os.close(fd)
    os.fsync(directory)


@contextmanager
def _verified_stale_state(layout, verifier):
    if verifier.verify_recovery_clean() is not True:
        raise RuntimeError("Native physical cleanup not confirmed")
    directory = os.open(layout.state, os.O_RDONLY | os.O_DIRECTORY |
                        os.O_NOFOLLOW | os.O_CLOEXEC)
    try:
        info = os.fstat(directory)
        if (info.st_uid != os.geteuid() or info.st_gid != os.getegid()
                or stat.S_IMODE(info.st_mode) != 0o700):
            raise RuntimeError("Invalid recovery state directory")
        names = _validate_markers(directory)
        # Caller already verified the ledger's exact reservation and holds
        # the lifecycle lock. No unknown file is removed.
        try:
            if names:
                _LOG.warning("IDE_RECOVERY_MARKERS box_id=%d markers=%s",
                             layout.box_id, ",".join(names))
            for name in names:
                os.unlink(name, dir_fd=directory)
            os.fsync(directory)
            if verifier.verify_pool_idle() is not True:
                raise RuntimeError("Native recovery readiness not confirmed")
            yield True
        except BaseException:
            _quarantine(directory)
            raise
    finally:
        os.close(directory)


@contextmanager
def verified_stale_box(box_id, verifier):
    with _locked_lifecycle(box_id, verifier) as layout:
        with _verified_stale_state(layout, verifier) as confirmed:
            yield confirmed


def reconcile_clean_run(ledger, *, run_id, mode, box_id, verifier):
    """Hold the lifecycle lock until the ledger's durable write completes."""
    if type(getattr(verifier, "box_id", None)) is not int or verifier.box_id != box_id:
        raise ValueError("Recovery verifier box mismatch")
    return ledger.reconcile_unknown(
        run_id, mode, box_id, lambda bound_box: verified_clean_box(bound_box, verifier))


def reconcile_stale_run(ledger, *, run_id, mode, box_id, verifier):
    """Explicit recovery of known stale markers, after physical cleanup."""
    if type(getattr(verifier, "box_id", None)) is not int or verifier.box_id != box_id:
        raise ValueError("Recovery verifier box mismatch")
    return ledger.reconcile_unknown(
        run_id, mode, box_id, lambda bound_box: verified_stale_box(bound_box, verifier))
