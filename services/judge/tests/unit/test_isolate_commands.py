import pytest

from sandbox.isolate_commands import IsolateCommands
from sandbox.language_adapters import get_language_adapter
from sandbox.resource_profiles import get_resource_profile


@pytest.fixture
def commands():
    return IsolateCommands(box_id=0)


@pytest.mark.parametrize(
    "box_id",
    [-1, True, None, "0", 1000],
)
def test_invalid_box_id(box_id):
    with pytest.raises(ValueError):
        IsolateCommands(box_id=box_id)


def test_init_command(commands):
    assert commands.init(
        disk_kib=32768,
        inode_limit=128,
    ) == (
        "/usr/local/bin/isolate",
        "--cg",
        "--box-id=0",
        "--quota=32768,128",
        "--init",
    )


def test_cleanup_command(commands):
    assert commands.cleanup() == (
        "/usr/local/bin/isolate",
        "--cg",
        "--box-id=0",
        "--cleanup",
    )


@pytest.mark.parametrize(
    "language,profile_name,phase",
    [
        ("cpp", "cpp-v1", "prepare"),
        ("cpp", "cpp-v1", "run"),
        ("python", "python-v1", "prepare"),
        ("python", "python-v1", "run"),
    ],
)
def test_resource_arguments(
    commands, language, profile_name, phase
):
    profile = get_resource_profile(
        language, profile_name
    )

    adapter = get_language_adapter(language)
    limits = getattr(profile, phase)

    argv = commands.execute(
        language=language,
        profile_name=profile_name,
        phase=phase,
        metadata_path="/run/judge/job.meta",
        capture_directory="/run/judge/capture",
    )

    assert argv[:3] == (
        "/usr/local/bin/isolate",
        "--cg",
        "--box-id=0",
    )

    assert f"--time={limits.cpu_seconds}" in argv
    assert f"--wall-time={limits.wall_seconds}" in argv
    assert f"--cg-mem={limits.memory_kib}" in argv
    assert f"--processes={limits.processes}" in argv
    assert f"--fsize={limits.disk_kib}" in argv
    assert "--open-files=128" in argv
    assert "--core=0" in argv
    assert "--extra-time=0" in argv

    assert "--meta=/run/judge/job.meta" in argv
    assert "--stderr=/judge-output/stderr.fifo" in argv

    assert (
        "--dir=/judge-output=/run/judge/capture"
        ":rw:noexec:norec"
    ) in argv

    assert "--share-net" not in argv
    assert "--inherit-fds" not in argv
    assert "--special-files" not in argv
    assert "--full-env" not in argv

    expected = (
        adapter.prepare_argv
        if phase == "prepare"
        else adapter.run_argv
    )

    separator = argv.index("--")

    assert argv[separator - 1] == "--run"
    assert argv[separator + 1:] == expected


@pytest.mark.parametrize(
    "disk,inodes",
    [
        (0, 128),
        (-1, 128),
        (32768, 0),
        (32768, True),
        ("32768", 128),
    ],
)
def test_invalid_quota(commands, disk, inodes):
    with pytest.raises(ValueError):
        commands.init(
            disk_kib=disk,
            inode_limit=inodes,
        )


@pytest.mark.parametrize(
    "path",
    [
        "",
        "relative/path",
        "/run/../etc",
        "/run/judge/a:b",
        "/run/judge/a=b",
        "/run/judge/a\nb",
        "/run/judge/a\x00b",
        "/",
        None,
    ],
)
def test_invalid_capture_directory(commands, path):
    with pytest.raises(ValueError):
        commands.execute(
            language="cpp",
            profile_name="cpp-v1",
            phase="run",
            metadata_path="/run/judge/job.meta",
            capture_directory=path,
        )


@pytest.mark.parametrize(
    "phase",
    ["compile", "shell", "", None],
)
def test_invalid_phase(commands, phase):
    with pytest.raises(ValueError):
        commands.execute(
            language="cpp",
            profile_name="cpp-v1",
            phase=phase,
            metadata_path="/run/judge/job.meta",
            capture_directory="/run/judge/capture",
        )


def test_profile_mismatch(commands):
    with pytest.raises(ValueError):
        commands.execute(
            language="cpp",
            profile_name="python-v1",
            phase="run",
            metadata_path="/run/judge/job.meta",
            capture_directory="/run/judge/capture",
        )


def test_native_explicit_sandbox_path():
    from sandbox.isolate_commands import IsolateCommands

    commands = IsolateCommands(box_id=0)

    for language in ("cpp", "python"):
        for phase in ("prepare", "run"):
            argv = commands.execute(
                language=language,
                profile_name=f"{language}-v1",
                phase=phase,
                metadata_path="/var/lib/judge-runtime/metadata/phase.meta",
                capture_directory="/var/lib/judge-runtime/capture",
            )

            assert argv.count(
                "--env=PATH=/usr/bin:/bin"
            ) == 1

            assert argv.index(
                "--env=PATH=/usr/bin:/bin"
            ) < argv.index("--run")

            assert "--full-env" not in argv
