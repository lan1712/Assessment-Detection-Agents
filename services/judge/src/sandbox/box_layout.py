"""Fixed resource identities for the two candidate VM slots.

Box 0 retains the existing layout. Box 1 is opt-in only; its
provisioning, actual kernel identity, and enforcement must be verified
before any native execution. This module does not authorize execution.
"""
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True, slots=True)
class BoxLayout:
    box_id: int = 0

    def __post_init__(self):
        if type(self.box_id) is not int or self.box_id not in (0, 1):
            raise ValueError("Unsupported box ID")

    @property
    def sandbox_uid(self):
        return 165536 + self.box_id

    @property
    def sandbox_gid(self):
        return 165536 + self.box_id

    @property
    def box(self):
        return Path("/var/local/lib/isolate") / str(self.box_id)

    @property
    def box_directory(self):
        return self.box / "box"

    @property
    def runtime(self):
        root = Path("/var/lib/judge-runtime")
        return root if self.box_id == 0 else root / "box-1"

    @property
    def state(self):
        return self.runtime / "state"

    @property
    def metadata(self):
        return self.runtime / "metadata"

    @property
    def metadata_path(self):
        return self.metadata / "phase.meta"

    @property
    def capture(self):
        return self.runtime / "capture"

    @property
    def fifo(self):
        return self.capture / "stderr.fifo"

    @property
    def lifecycle_lock(self):
        return self.runtime / "lifecycle.lock"

    @property
    def isolate_lock(self):
        return Path("/run/isolate/locks") / str(self.box_id)

    @property
    def cgroup(self):
        return Path("/sys/fs/cgroup/isolate.slice/isolate.service") / f"box-{self.box_id}"

    @property
    def quota_helper(self):
        base = "/usr/local/libexec/judge-quota-state-probe"
        return base if self.box_id == 0 else base + "-box1"
