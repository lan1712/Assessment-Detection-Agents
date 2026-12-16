from unittest.mock import MagicMock

import pytest

import sandbox.linux_operations as mod

from sandbox.language_adapters import get_language_adapter
from sandbox.resource_profiles import get_resource_profile


@pytest.fixture
def runtime(monkeypatch):
    verifier = MagicMock()

    verifier.verify_environment.return_value = True
    verifier.verify_quota.return_value = True
    verifier.verify_idle.return_value = True
    verifier.verify_initialized.return_value = True
    verifier.verify_clean.return_value = True

    for name in (
        "run_control",
        "stage_file",
        "execute_phase",
        "verify_directory",
        "verify_empty_cgroup",
        "verify_absent",
        "read_artifact",
        "read_metadata",
    ):
        monkeypatch.setattr(mod, name, MagicMock())

    ops = mod.NativeLinuxOperations(
        verifier=verifier,
    )

    return ops, verifier


def test_missing_verifier_rejected():
    with pytest.raises(ValueError):
        mod.NativeLinuxOperations(verifier=None)


def test_incomplete_verifier_rejected():
    with pytest.raises(ValueError):
        mod.NativeLinuxOperations(verifier=object())


def test_idle_checks(runtime):
    ops, verifier = runtime

    ops.verify_idle()

    verifier.verify_environment.assert_called_once()
    verifier.verify_idle.assert_called_once()


@pytest.mark.parametrize("value", [
    False, None, 1, "true",
])
def test_environment_fail_closed(runtime, value):
    ops, verifier = runtime

    verifier.verify_environment.return_value = value

    with pytest.raises(mod.NativeOperationsError):
        ops.verify_idle()

    verifier.verify_idle.assert_not_called()


def test_idle_failure(runtime):
    ops, verifier = runtime

    verifier.verify_idle.return_value = False

    with pytest.raises(mod.NativeOperationsError):
        ops.verify_idle()


def test_initialize(runtime):
    ops, verifier = runtime

    limits = get_resource_profile(
        "cpp", "cpp-v1"
    ).prepare

    ops.verify_idle()

    ops.initialize(
        limits=limits,
        inode_limit=1024,
    )

    mod.run_control.assert_called_once_with((
        "/usr/local/bin/isolate",
        "--cg",
        "--box-id=0",
        "--quota=65536,1024",
        "--init",
    ))

    verifier.verify_initialized.assert_called_once()


def test_initialize_without_idle_rejected(runtime):
    ops, _ = runtime

    limits = get_resource_profile(
        "cpp", "cpp-v1"
    ).prepare

    with pytest.raises(mod.NativeOperationsError):
        ops.initialize(
            limits=limits,
            inode_limit=1024,
        )

    mod.run_control.assert_not_called()


def initialize(runtime):
    ops, _ = runtime

    limits = get_resource_profile(
        "cpp", "cpp-v1"
    ).prepare

    ops.verify_idle()

    ops.initialize(
        limits=limits,
        inode_limit=1024,
    )

    return limits


def test_quota_verified(runtime):
    ops, verifier = runtime

    limits = initialize(runtime)

    ops.verify_quota(
        limits=limits,
        inode_limit=1024,
    )

    verifier.verify_quota.assert_called_once_with(
        disk_kib=65536,
        inode_limit=1024,
    )


@pytest.mark.parametrize("value", [
    False, None, 1,
])
def test_quota_fail_closed(runtime, value):
    ops, verifier = runtime

    limits = initialize(runtime)

    verifier.verify_quota.return_value = value

    with pytest.raises(mod.NativeOperationsError):
        ops.verify_quota(
            limits=limits,
            inode_limit=1024,
        )

    mod.stage_file.assert_not_called()
    mod.execute_phase.assert_not_called()


def test_mismatched_quota_rejected(runtime):
    ops, verifier = runtime

    limits = initialize(runtime)

    with pytest.raises(mod.NativeOperationsError):
        ops.verify_quota(
            limits=limits,
            inode_limit=2048,
        )

    verifier.verify_quota.assert_not_called()


def test_stage_without_quota_rejected(runtime):
    ops, _ = runtime

    initialize(runtime)

    with pytest.raises(mod.NativeOperationsError):
        ops.stage(
            adapter=get_language_adapter("cpp"),
            source=b"source",
            artifact=None,
        )

    mod.stage_file.assert_not_called()


def ready(runtime):
    ops, _ = runtime

    limits = initialize(runtime)

    ops.verify_quota(
        limits=limits,
        inode_limit=1024,
    )


def test_source_staging(runtime):
    ops, _ = runtime

    ready(runtime)

    ops.stage(
        adapter=get_language_adapter("cpp"),
        source=b"source",
        artifact=None,
    )

    mod.stage_file.assert_called_once_with(
        mod.BOX_DIRECTORY,
        "main.cpp",
        b"source",
        executable=False,
        maximum_bytes=262144,
    )


def test_artifact_staging(runtime):
    ops, _ = runtime

    ready(runtime)

    ops.stage(
        adapter=get_language_adapter("cpp"),
        source=None,
        artifact=b"binary",
    )

    mod.stage_file.assert_called_once_with(
        mod.BOX_DIRECTORY,
        "main",
        b"binary",
        executable=True,
        maximum_bytes=16777216,
    )


def test_invalid_python_artifact(runtime):
    ops, _ = runtime

    ready(runtime)

    with pytest.raises(mod.NativeOperationsError):
        ops.stage(
            adapter=get_language_adapter("python"),
            source=None,
            artifact=b"binary",
        )


def test_execute_without_staging_rejected(runtime):
    ops, _ = runtime

    ready(runtime)

    with pytest.raises(mod.NativeOperationsError):
        ops.execute(
            adapter=get_language_adapter("cpp"),
            profile=get_resource_profile(
                "cpp", "cpp-v1"
            ),
            phase="prepare",
            stdin=b"",
        )

    mod.execute_phase.assert_not_called()


def execute(runtime):
    ops, _ = runtime

    ready(runtime)

    adapter = get_language_adapter("cpp")

    ops.stage(
        adapter=adapter,
        source=b"source",
        artifact=None,
    )

    return ops.execute(
        adapter=adapter,
        profile=get_resource_profile(
            "cpp", "cpp-v1"
        ),
        phase="prepare",
        stdin=b"",
    )


def test_execution_delegated(runtime):
    result = execute(runtime)

    assert result is mod.execute_phase.return_value

    kwargs = mod.execute_phase.call_args.kwargs

    assert kwargs["phase"] == "prepare"
    assert kwargs["stdin"] == b""
    assert kwargs["metadata_path"] == mod.METADATA_PATH
    assert (
        kwargs["capture_directory"]
        == mod.CAPTURE_DIRECTORY
    )


def test_artifact_before_empty_cgroup_rejected(runtime):
    ops, _ = runtime

    execute(runtime)

    with pytest.raises(mod.NativeOperationsError):
        ops.extract_artifact(
            adapter=get_language_adapter("cpp"),
            maximum_bytes=16777216,
        )

    mod.read_artifact.assert_not_called()


def test_artifact_after_empty_cgroup(runtime):
    ops, _ = runtime

    execute(runtime)

    ops.verify_empty_cgroup()

    result = ops.extract_artifact(
        adapter=get_language_adapter("cpp"),
        maximum_bytes=16777216,
    )

    assert result is mod.read_artifact.return_value

    from unittest.mock import call

    assert mod.verify_empty_cgroup.call_args_list == [
        call(mod.CGROUP_DIRECTORY),
        call(mod.CGROUP_DIRECTORY),
    ]


def test_cleanup_before_empty_cgroup_rejected(runtime):
    ops, _ = runtime

    execute(runtime)

    with pytest.raises(mod.NativeOperationsError):
        ops.cleanup()


def test_complete_lifecycle(runtime, monkeypatch):
    ops, verifier = runtime

    execute(runtime)

    ops.verify_empty_cgroup()

    unlink = MagicMock()

    monkeypatch.setattr(
        mod.os, "unlink", unlink
    )

    ops.cleanup()
    ops.verify_clean()

    unlink.assert_called_once_with(
        mod.METADATA_PATH
    )

    verifier.verify_clean.assert_called_once()

    ops.verify_idle()


def test_cleanup_verification_failure(
    runtime, monkeypatch
):
    ops, verifier = runtime

    execute(runtime)
    ops.verify_empty_cgroup()

    monkeypatch.setattr(
        mod.os, "unlink", MagicMock()
    )

    ops.cleanup()

    verifier.verify_clean.return_value = False

    with pytest.raises(mod.NativeOperationsError):
        ops.verify_clean()

    with pytest.raises(mod.NativeOperationsError):
        ops.verify_idle()
