"""Fixed Isolate command construction.

This module constructs arguments only.

It does not launch processes, authorize execution,
validate filesystem ownership, or enforce resources.
"""

import re
from dataclasses import dataclass

from sandbox.language_adapters import get_language_adapter
from sandbox.resource_profiles import get_resource_profile


ISOLATE_BINARY = "/usr/local/bin/isolate"

_SAFE_PATH = re.compile(
    r"/[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*"
)


def _validate_path(value: str) -> str:
    if type(value) is not str:
        raise ValueError("Invalid runtime path")

    if not _SAFE_PATH.fullmatch(value):
        raise ValueError("Invalid runtime path")

    if any(
        part in (".", "..")
        for part in value.split("/")
    ):
        raise ValueError("Invalid runtime path")

    return value


@dataclass(frozen=True, slots=True)
class IsolateCommands:
    box_id: int

    def __post_init__(self):
        # Only the two explicitly supported slots are accepted.
        if type(self.box_id) is not int or self.box_id not in (0, 1):
            raise ValueError("Unsupported box ID")

    def _base(self) -> tuple[str, ...]:
        return (
            ISOLATE_BINARY,
            "--cg",
            f"--box-id={self.box_id}",
        )

    def init(
        self,
        *,
        disk_kib: int,
        inode_limit: int,
    ) -> tuple[str, ...]:
        for value in (disk_kib, inode_limit):
            if type(value) is not int or value <= 0:
                raise ValueError("Invalid quota")

        return self._base() + (
            f"--quota={disk_kib},{inode_limit}",
            "--init",
        )

    def cleanup(self) -> tuple[str, ...]:
        return self._base() + (
            "--cleanup",
        )

    def execute(
        self,
        *,
        language: str,
        profile_name: str,
        phase: str,
        metadata_path: str,
        capture_directory: str,
    ) -> tuple[str, ...]:
        profile = get_resource_profile(
            language,
            profile_name,
        )

        adapter = get_language_adapter(language)

        if phase == "prepare":
            limits = profile.prepare
            program = adapter.prepare_argv

        elif phase == "run":
            limits = profile.run
            program = adapter.run_argv

        else:
            raise ValueError("Unsupported execution phase")

        metadata_path = _validate_path(metadata_path)

        capture_directory = _validate_path(
            capture_directory
        )

        return self._base() + (
            f"--cg-mem={limits.memory_kib}",
            f"--time={limits.cpu_seconds}",
            f"--wall-time={limits.wall_seconds}",
            "--extra-time=0",
            f"--processes={limits.processes}",
            f"--open-files={limits.open_files}",
            f"--fsize={limits.disk_kib}",
            f"--core={limits.core_kib}",
            f"--meta={metadata_path}",
            (
                "--dir=/judge-output="
                + capture_directory
                + ":rw:noexec:norec"
            ),
            "--stderr=/judge-output/stderr.fifo",
            "--env=PATH=/usr/bin:/bin",
            "--run",
            "--",
        ) + program
