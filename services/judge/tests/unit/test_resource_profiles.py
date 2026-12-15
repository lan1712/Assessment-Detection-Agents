from dataclasses import FrozenInstanceError

import pytest

from sandbox.resource_profiles import (
    ResourceLimits,
    get_resource_profile,
)


@pytest.mark.parametrize(
    "language,name,prepare,run",
    [
        (
            "cpp",
            "cpp-v1",
            (20, 40, 512, 32, 64),
            (2, 5, 128, 1, 32),
        ),
        (
            "python",
            "python-v1",
            (5, 10, 256, 1, 32),
            (4, 8, 256, 1, 32),
        ),
    ],
)
def test_exact_resource_profiles(
    language, name, prepare, run
):
    profile = get_resource_profile(language, name)

    for limits, expected in [
        (profile.prepare, prepare),
        (profile.run, run),
    ]:
        assert (
            limits.cpu_seconds,
            limits.wall_seconds,
            limits.memory_kib // 1024,
            limits.processes,
            limits.disk_kib // 1024,
        ) == expected

        assert limits.stdout_bytes == 1048576
        assert limits.stderr_bytes == 1048576
        assert limits.open_files == 128
        assert limits.core_kib == 0


@pytest.mark.parametrize(
    "language,name",
    [
        ("cpp", "python-v1"),
        ("python", "cpp-v1"),
        ("cpp", "unknown"),
        ("java", "java-v1"),
        ("CPP", "cpp-v1"),
        ("", ""),
        (None, None),
    ],
)
def test_invalid_profiles_fail_closed(language, name):
    with pytest.raises(ValueError):
        get_resource_profile(language, name)


def test_profile_is_immutable():
    profile = get_resource_profile("cpp", "cpp-v1")

    with pytest.raises(FrozenInstanceError):
        profile.run.cpu_seconds = 999

    with pytest.raises(FrozenInstanceError):
        profile.name = "custom"


@pytest.mark.parametrize(
    "field,value",
    [
        ("cpu_seconds", 0),
        ("wall_seconds", -1),
        ("memory_kib", True),
        ("processes", 0),
        ("disk_kib", 0),
        ("stdout_bytes", 0),
        ("stderr_bytes", -1),
        ("open_files", 0),
        ("core_kib", 1),
    ],
)
def test_invalid_limits(field, value):
    kwargs = {
        "cpu_seconds": 2,
        "wall_seconds": 5,
        "memory_kib": 131072,
        "processes": 1,
        "disk_kib": 32768,
    }

    kwargs[field] = value

    with pytest.raises(ValueError):
        ResourceLimits(**kwargs)


def test_wall_limit_cannot_be_below_cpu_limit():
    with pytest.raises(ValueError):
        ResourceLimits(
            cpu_seconds=10,
            wall_seconds=5,
            memory_kib=131072,
            processes=1,
            disk_kib=32768,
        )


def test_submission_constraints():
    profile = get_resource_profile("cpp", "cpp-v1")

    assert profile.source_bytes == 262144
    assert profile.max_test_cases == 30
    assert profile.artifact_bytes == 16777216
