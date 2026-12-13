"""Immutable internal resource profiles.

Configuration only. This module does not enforce limits
or execute submissions.
"""

from dataclasses import dataclass
from types import MappingProxyType


@dataclass(frozen=True, slots=True)
class ResourceLimits:
    cpu_seconds: int
    wall_seconds: int
    memory_kib: int
    processes: int
    disk_kib: int
    stdout_bytes: int = 1024 * 1024
    stderr_bytes: int = 1024 * 1024
    open_files: int = 128
    core_kib: int = 0

    def __post_init__(self):
        for name in (
            "cpu_seconds",
            "wall_seconds",
            "memory_kib",
            "processes",
            "disk_kib",
            "stdout_bytes",
            "stderr_bytes",
            "open_files",
        ):
            value = getattr(self, name)

            if type(value) is not int or value <= 0:
                raise ValueError(
                    f"Invalid resource limit: {name}"
                )

        if self.wall_seconds < self.cpu_seconds:
            raise ValueError(
                "Wall limit cannot be below CPU limit"
            )

        if type(self.core_kib) is not int or self.core_kib != 0:
            raise ValueError("Core dumps must be disabled")


@dataclass(frozen=True, slots=True)
class ResourceProfile:
    name: str
    language: str
    prepare: ResourceLimits
    run: ResourceLimits
    source_bytes: int = 256 * 1024
    max_test_cases: int = 30
    artifact_bytes: int = 16 * 1024 * 1024


_PROFILES = MappingProxyType({
    ("cpp", "cpp-v1"): ResourceProfile(
        name="cpp-v1",
        language="cpp",
        prepare=ResourceLimits(
            cpu_seconds=20,
            wall_seconds=40,
            memory_kib=512 * 1024,
            processes=32,
            disk_kib=64 * 1024,
        ),
        run=ResourceLimits(
            cpu_seconds=2,
            wall_seconds=5,
            memory_kib=128 * 1024,
            processes=1,
            disk_kib=32 * 1024,
        ),
    ),
    ("python", "python-v1"): ResourceProfile(
        name="python-v1",
        language="python",
        prepare=ResourceLimits(
            cpu_seconds=5,
            wall_seconds=10,
            memory_kib=256 * 1024,
            processes=1,
            disk_kib=32 * 1024,
        ),
        run=ResourceLimits(
            cpu_seconds=4,
            wall_seconds=8,
            memory_kib=256 * 1024,
            processes=1,
            disk_kib=32 * 1024,
        ),
    ),
})


def get_resource_profile(
    language: str,
    name: str,
) -> ResourceProfile:
    if type(language) is not str or type(name) is not str:
        raise ValueError("Unsupported resource profile")

    try:
        return _PROFILES[(language, name)]
    except KeyError:
        raise ValueError(
            "Unsupported resource profile"
        ) from None
