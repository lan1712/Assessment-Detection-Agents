"""Concrete operations for a dedicated native Isolate box.

A trusted verifier is mandatory. It must establish actual
kernel quota enforcement, filesystem identity, permissions,
cgroup configuration and lifecycle cleanliness.

No permissive default verifier or host fallback exists.
"""

import os

from pathlib import Path
from typing import Protocol

from sandbox.box_layout import BoxLayout
from sandbox.isolate_commands import IsolateCommands

from sandbox.linux_process_execution import (
    execute_phase,
    read_metadata,
    run_control,
)

from sandbox.linux_staging import (
    stage_file,
    verify_absent,
    verify_directory,
    verify_empty_cgroup,
)

from sandbox.artifact_validation import read_artifact
from sandbox.language_adapters import get_language_adapter
from sandbox.resource_profiles import get_resource_profile


BOX_ROOT = Path("/var/local/lib/isolate")
BOX_DIRECTORY = BOX_ROOT / "0" / "box"

RUNTIME_DIRECTORY = Path("/var/lib/judge-runtime")

CAPTURE_DIRECTORY = RUNTIME_DIRECTORY / "capture"

METADATA_PATH = (
    RUNTIME_DIRECTORY / "metadata" / "phase.meta"
)

CGROUP_DIRECTORY = Path(
    "/sys/fs/cgroup/isolate.slice/"
    "isolate.service/box-0"
)


class NativeOperationsError(RuntimeError):
    pass


class NativeEnvironmentVerifier(Protocol):
    def verify_environment(self) -> bool: ...

    def verify_idle(self) -> bool: ...

    def verify_initialized(self) -> bool: ...

    def verify_quota(
        self, *, disk_kib, inode_limit
    ) -> bool: ...

    def verify_clean(self) -> bool: ...


class NativeLinuxOperations:
    def __init__(
        self,
        *,
        verifier: NativeEnvironmentVerifier,
        box_id=0,
    ):
        required = (
            "verify_environment",
            "verify_idle",
            "verify_initialized",
            "verify_quota",
            "verify_clean",
        )

        if not all(
            callable(getattr(verifier, name, None))
            for name in required
        ):
            raise ValueError(
                "Trusted environment verifier required"
            )

        self._layout = BoxLayout(box_id)
        verifier_id = getattr(verifier, "box_id", None)
        if box_id != 0 or type(verifier_id) is int:
            if type(verifier_id) is not int or verifier_id != box_id:
                raise ValueError("Verifier box mismatch")
        self._verifier = verifier
        self._commands = IsolateCommands(box_id=box_id)
        self._box_kwargs = {"box_id": box_id} if box_id else {}
        self._state = "NEW"

        self._limits = None
        self._inode_limit = None
        self._adapter = None
        self._staged_source = None

    def _require(self, state):
        if self._state != state:
            raise NativeOperationsError(
                "Invalid native operations state"
            )

    @staticmethod
    def _confirmed(result):
        if result is not True:
            raise NativeOperationsError(
                "Native prerequisite not confirmed"
            )

    def verify_idle(self):
        self._require("NEW")

        self._state = "CHECKING"

        self._confirmed(
            self._verifier.verify_environment()
        )

        self._confirmed(
            self._verifier.verify_idle()
        )

        verify_absent(self._layout.metadata_path)

        self._state = "IDLE"

    def initialize(
        self, *, limits, inode_limit
    ):
        self._require("IDLE")

        self._state = "INITIALIZING"

        run_control(
            self._commands.init(
                disk_kib=limits.disk_kib,
                inode_limit=inode_limit,
            ),
            **self._box_kwargs,
        )

        self._confirmed(
            self._verifier.verify_initialized()
        )

        verify_directory(
            self._layout.box_directory,
            uid=os.geteuid(),
            mode=0o700,
        )

        verify_empty_cgroup(self._layout.cgroup)

        self._limits = limits
        self._inode_limit = inode_limit

        self._state = "INITIALIZED"

    def verify_quota(
        self, *, limits, inode_limit
    ):
        self._require("INITIALIZED")

        self._state = "VERIFYING_QUOTA"

        if (
            limits != self._limits
            or type(inode_limit) is not int
            or inode_limit != self._inode_limit
        ):
            raise NativeOperationsError(
                "Quota configuration mismatch"
            )

        self._confirmed(
            self._verifier.verify_quota(
                disk_kib=limits.disk_kib,
                inode_limit=inode_limit,
            )
        )

        self._state = "QUOTA_VERIFIED"

    def stage(
        self, *, adapter, source, artifact
    ):
        self._require("QUOTA_VERIFIED")

        self._state = "STAGING"

        if adapter != get_language_adapter(
            adapter.language
        ):
            raise NativeOperationsError(
                "Invalid adapter"
            )

        if (
            type(source) is bytes
            and artifact is None
        ):
            source.decode("utf-8")

            stage_file(
                self._layout.box_directory,
                adapter.source_name,
                source,
                executable=False,
                maximum_bytes=262144,
            )

            self._staged_source = True

        elif (
            source is None
            and type(artifact) is bytes
            and adapter.language == "cpp"
        ):
            stage_file(
                self._layout.box_directory,
                adapter.artifact_name,
                artifact,
                executable=True,
                maximum_bytes=16777216,
            )

            self._staged_source = False

        else:
            raise NativeOperationsError(
                "Invalid staging payload"
            )

        self._adapter = adapter

        self._state = "STAGED"

    def execute(
        self, *, adapter, profile, phase, stdin
    ):
        self._require("STAGED")

        self._state = "EXECUTING"

        if (
            adapter != self._adapter
            or profile != get_resource_profile(
                adapter.language, profile.name
            )
            or phase not in ("prepare", "run")
        ):
            raise NativeOperationsError(
                "Invalid phase configuration"
            )

        limits = (
            profile.prepare
            if phase == "prepare"
            else profile.run
        )

        needs_source = (
            phase == "prepare"
            or adapter.language == "python"
        )

        if (
            limits != self._limits
            or self._staged_source != needs_source
            or (phase == "prepare" and stdin)
        ):
            raise NativeOperationsError(
                "Execution configuration mismatch"
            )

        self._confirmed(
            self._verifier.verify_environment()
        )

        self._confirmed(
            self._verifier.verify_quota(
                disk_kib=limits.disk_kib,
                inode_limit=self._inode_limit,
            )
        )

        result = execute_phase(
            adapter=adapter,
            profile=profile,
            phase=phase,
            stdin=stdin,
            metadata_path=self._layout.metadata_path,
            capture_directory=self._layout.capture,
            **self._box_kwargs,
        )

        self._state = "EXECUTED"

        return result

    def verify_empty_cgroup(self):
        self._require("EXECUTED")

        self._state = "CHECKING_CGROUP"

        verify_empty_cgroup(self._layout.cgroup)

        verify_directory(
            self._layout.box_directory,
            uid=os.geteuid(),
            mode=0o700,
        )

        self._state = "EMPTY"

    def extract_artifact(
        self, *, adapter, maximum_bytes
    ):
        self._require("EMPTY")

        if (
            adapter != self._adapter
            or adapter.language != "cpp"
            or self._staged_source is not True
        ):
            raise NativeOperationsError(
                "Invalid artifact extraction"
            )

        return read_artifact(
            self._layout.box_directory / adapter.artifact_name,
            maximum_bytes=maximum_bytes,
            expected_uid=os.geteuid(),
        )

    def cleanup(self):
        self._require("EMPTY")

        self._state = "CLEANING"

        run_control(
            self._commands.cleanup(),
            **self._box_kwargs,
        )

        read_metadata(self._layout.metadata_path)

        os.unlink(self._layout.metadata_path)

        self._state = "CLEANED"

    def verify_clean(self):
        self._require("CLEANED")

        self._state = "VERIFYING_CLEAN"

        self._confirmed(
            self._verifier.verify_clean()
        )

        verify_absent(self._layout.metadata_path)

        self._limits = None
        self._inode_limit = None
        self._adapter = None
        self._staged_source = None

        self._state = "NEW"
