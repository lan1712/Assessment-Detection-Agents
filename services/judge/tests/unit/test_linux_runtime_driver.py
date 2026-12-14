from dataclasses import dataclass

import pytest

from sandbox.linux_runtime_driver import (
    LinuxRuntimeDriver,
    LinuxRuntimeError,
)
from sandbox.language_adapters import get_language_adapter
from sandbox.resource_profiles import get_resource_profile


@dataclass
class Capture:
    returncode: int = 0
    stdout: bytes = b"42\n"
    metadata: bytes = b"exitcode:0\n"
    stdout_overflow: bool = False
    stderr_overflow: bool = False
    capture_complete: bool = True


class FakeGuard:
    def __init__(self):
        self.events = []

    def acquire(self):
        self.events.append("acquire")

    def release(self):
        self.events.append("release")

    def quarantine(self):
        self.events.append("quarantine")


class FakeOperations:
    def __init__(self):
        self.events = []
        self.fail_at = None
        self.capture = Capture()

    def step(self, name):
        self.events.append(name)

        if self.fail_at == name:
            raise RuntimeError(name)

    def verify_idle(self):
        self.step("idle")

    def initialize(self, *, limits, inode_limit):
        self.step("init")

    def verify_quota(self, *, limits, inode_limit):
        self.step("quota")

    def stage(self, *, adapter, source, artifact):
        self.step("stage")

    def execute(self, *, adapter, profile, phase, stdin):
        self.step("execute")
        return self.capture

    def verify_empty_cgroup(self):
        self.step("empty")

    def extract_artifact(self, *, adapter, maximum_bytes):
        self.step("artifact")
        return b"synthetic-binary"

    def cleanup(self):
        self.step("cleanup")

    def verify_clean(self):
        self.step("clean")


@pytest.fixture
def runtime():
    guard = FakeGuard()
    operations = FakeOperations()

    driver = LinuxRuntimeDriver(
        guard=guard,
        operations=operations,
        inode_limit=1024,
    )

    return driver, guard, operations


def execute(driver, language="cpp", phase="prepare"):
    adapter = get_language_adapter(language)
    profile = get_resource_profile(
        language, language + "-v1"
    )

    source = b"synthetic-source"
    artifact = None

    if language == "cpp" and phase == "run":
        source = None
        artifact = b"synthetic-binary"

    return driver.execute(
        adapter=adapter,
        profile=profile,
        phase=phase,
        source=source,
        artifact=artifact,
        stdin=b"",
    )


def test_cpp_prepare(runtime):
    driver, guard, operations = runtime

    driver.acquire()
    result = execute(driver)

    assert result.artifact == b"synthetic-binary"
    assert result.cleanup_confirmed is True

    assert operations.events == [
        "idle", "init", "quota", "stage",
        "execute", "empty", "artifact",
        "cleanup", "clean",
    ]

    driver.release()

    assert guard.events == ["acquire", "release"]


def test_python_prepare(runtime):
    driver, _, operations = runtime

    driver.acquire()
    result = execute(driver, "python")

    assert result.artifact is None
    assert "artifact" not in operations.events

    driver.release()


def test_cpp_run(runtime):
    driver, _, operations = runtime

    driver.acquire()
    result = execute(driver, "cpp", "run")

    assert result.stdout == b"42\n"
    assert result.cleanup_confirmed is True
    assert "artifact" not in operations.events

    driver.release()


def test_fresh_phase_per_execution(runtime):
    driver, _, operations = runtime

    driver.acquire()

    execute(driver)
    execute(driver, "cpp", "run")
    execute(driver, "cpp", "run")

    assert operations.events.count("init") == 3
    assert operations.events.count("cleanup") == 3
    assert operations.events.count("clean") == 3

    driver.release()


def test_failed_compile_does_not_extract(runtime):
    driver, _, operations = runtime

    operations.capture.returncode = 1

    driver.acquire()
    result = execute(driver)

    assert result.returncode == 1
    assert result.artifact is None
    assert "artifact" not in operations.events

    driver.release()


@pytest.mark.parametrize("failure", [
    "idle",
    "init",
    "quota",
    "stage",
    "execute",
    "empty",
    "artifact",
    "cleanup",
    "clean",
])
def test_uncertain_failure_quarantines(runtime, failure):
    driver, guard, operations = runtime

    driver.acquire()
    operations.fail_at = failure

    with pytest.raises(LinuxRuntimeError):
        execute(driver)

    assert guard.events == [
        "acquire", "quarantine",
    ]

    with pytest.raises(LinuxRuntimeError):
        driver.release()

    with pytest.raises(LinuxRuntimeError):
        execute(driver)

    assert "release" not in guard.events


def test_execution_without_lock_rejected(runtime):
    driver, _, operations = runtime

    with pytest.raises(LinuxRuntimeError):
        execute(driver)

    assert operations.events == []


def test_double_acquire_rejected(runtime):
    driver, _, _ = runtime

    driver.acquire()

    with pytest.raises(LinuxRuntimeError):
        driver.acquire()

    driver.release()


def test_quarantine_idempotent(runtime):
    driver, guard, _ = runtime

    driver.acquire()
    driver.quarantine()
    driver.quarantine()

    assert guard.events == [
        "acquire", "quarantine",
    ]


@pytest.mark.parametrize("value", [
    0, -1, True, None, "1024",
])
def test_invalid_inode_limit(value):
    with pytest.raises(ValueError):
        LinuxRuntimeDriver(
            guard=FakeGuard(),
            operations=FakeOperations(),
            inode_limit=value,
        )


def test_quota_failure_prevents_execution(runtime):
    driver, _, operations = runtime

    driver.acquire()
    operations.fail_at = "quota"

    with pytest.raises(LinuxRuntimeError):
        execute(driver)

    assert "stage" not in operations.events
    assert "execute" not in operations.events


def test_noncanonical_profile_rejected(runtime):
    from dataclasses import replace

    driver, _, operations = runtime

    driver.acquire()

    profile = get_resource_profile("cpp", "cpp-v1")
    modified = replace(profile, source_bytes=999999)

    with pytest.raises(LinuxRuntimeError):
        driver.execute(
            adapter=get_language_adapter("cpp"),
            profile=modified,
            phase="prepare",
            source=b"source",
            artifact=None,
            stdin=b"",
        )

    assert "init" not in operations.events


@pytest.mark.parametrize("failure", [None, "cleanup", "clean"])
def test_oversized_artifact_cleanup(runtime, tmp_path, failure):
    from sandbox.artifact_validation import read_artifact
    import os

    driver, guard, operations = runtime

    path = tmp_path / "oversized"
    with path.open("wb") as stream:
        stream.truncate(17 * 1024 * 1024)
    path.chmod(0o700)

    original_extract = operations.extract_artifact

    def extract(*, adapter, maximum_bytes):
        operations.step("artifact")
        return read_artifact(
            path,
            maximum_bytes=maximum_bytes,
            expected_uid=os.geteuid(),
        )

    operations.extract_artifact = extract
    operations.fail_at = failure
    driver.acquire()

    if failure is not None:
        with pytest.raises(LinuxRuntimeError):
            execute(driver)

        assert failure in operations.events
        assert guard.events == ["acquire", "quarantine"]
        return

    result = execute(driver)

    assert result.artifact is None
    assert result.cleanup_confirmed is True
    assert operations.events[-3:] == [
        "artifact", "cleanup", "clean",
    ]

    driver.release()
    assert guard.events == ["acquire", "release"]

    operations.extract_artifact = original_extract

    driver = LinuxRuntimeDriver(
        guard=guard,
        operations=operations,
        inode_limit=1024,
    )
    driver.acquire()

    result = execute(driver)
    assert result.artifact == b"synthetic-binary"
    assert result.cleanup_confirmed is True

    driver.release()

    assert guard.events == [
        "acquire", "release", "acquire", "release",
    ]
