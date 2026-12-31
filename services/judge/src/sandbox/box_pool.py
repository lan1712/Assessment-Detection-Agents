"""Process-local bounded reservation of explicitly configured Isolate boxes.

A reservation is not sandbox authorization. The native runtime must still
acquire its own durable LifecycleGuard and enforce all OS checks and quotas.
No sandbox execution, queue, or automatic crash recovery is provided here.
"""
from dataclasses import dataclass
from threading import Lock


class PoolBusy(RuntimeError):
    """An eligible slot is currently leased."""


class PoolUnavailable(RuntimeError):
    """No slot can safely be issued or returned."""


@dataclass(frozen=True, slots=True, eq=False)
class BoxLease:
    box_id: int


class BoxPool:
    """Reserve one of at most two slots, defaulting to box 0.

    verify_idle is trusted composition code and must check shared environment
    prerequisites and the named slot independently, including durable state.
    Calls run under the pool lock and must not re-enter this pool.
    """

    def __init__(self, *, verify_idle, capacity=1):
        if type(capacity) is not int or capacity not in (1, 2):
            raise ValueError("Unsupported box capacity")
        if not callable(verify_idle):
            raise ValueError("Trusted per-box idle verifier required")
        self._verify_idle = verify_idle
        self._lock = Lock()
        self._states = dict.fromkeys(range(capacity), "IDLE")
        self._leases = {}

    def _verified_idle(self, box_id):
        try:
            return self._verify_idle(box_id) is True
        except Exception:
            return False

    def has_ready(self):
        """Observe a verified idle slot without reserving it."""
        with self._lock:
            return any(
                state == "IDLE" and self._verified_idle(box_id)
                for box_id, state in self._states.items()
            )

    def acquire(self):
        """Reserve an idle, verified box; never wait or overcommit."""
        with self._lock:
            for box_id, state in self._states.items():
                if state != "IDLE":
                    continue
                # Fail closed even if verification is interrupted.
                self._states[box_id] = "QUARANTINED"
                if not self._verified_idle(box_id):
                    continue
                lease = BoxLease(box_id)
                self._leases[box_id] = lease
                self._states[box_id] = "LEASED"
                return lease
            if "LEASED" in self._states.values():
                raise PoolBusy("All usable boxes are busy")
            raise PoolUnavailable("No verified idle box")

    def _validate_lease(self, lease):
        if (
            type(lease) is not BoxLease
            or type(lease.box_id) is not int
            or self._leases.get(lease.box_id) is not lease
            or self._states.get(lease.box_id) != "LEASED"
        ):
            raise ValueError("Invalid or stale box lease")
        return lease.box_id

    def release(self, lease, *, cleanup_confirmed):
        """Return a box only after confirmed cleanup and a fresh idle check."""
        with self._lock:
            box_id = self._validate_lease(lease)
            self._states[box_id] = "QUARANTINED"
            del self._leases[box_id]
            if cleanup_confirmed is not True or not self._verified_idle(box_id):
                raise PoolUnavailable("Box cleanup not confirmed")
            self._states[box_id] = "IDLE"

    def quarantine(self, lease):
        """Retire a reservation from this pool; native quarantine is separate."""
        with self._lock:
            box_id = self._validate_lease(lease)
            self._states[box_id] = "QUARANTINED"
            del self._leases[box_id]

    def snapshot(self):
        """Copy scheduler states without exposing leases."""
        with self._lock:
            return dict(self._states)
