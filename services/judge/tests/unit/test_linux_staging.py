import os

import pytest

from sandbox.linux_staging import (
    StagingError,
    stage_file,
    verify_directory,
    verify_empty_cgroup,
    verify_absent,
)


def test_stage_source(tmp_path):
    tmp_path.chmod(0o700)

    stage_file(
        tmp_path, "main.cpp", b"source",
        executable=False,
        maximum_bytes=262144,
    )

    path = tmp_path / "main.cpp"

    assert path.read_bytes() == b"source"
    assert path.stat().st_mode & 0o777 == 0o600


def test_stage_artifact(tmp_path):
    tmp_path.chmod(0o700)

    stage_file(
        tmp_path, "main", b"binary",
        executable=True,
        maximum_bytes=16777216,
    )

    path = tmp_path / "main"

    assert path.read_bytes() == b"binary"
    assert path.stat().st_mode & 0o777 == 0o700


@pytest.mark.parametrize("name", [
    "../main", "/main", ".", "..",
    "other.py", "a/main.py",
])
def test_invalid_filename(tmp_path, name):
    with pytest.raises(StagingError):
        stage_file(
            tmp_path, name, b"x",
            executable=False,
            maximum_bytes=100,
        )


def test_existing_file_rejected(tmp_path):
    tmp_path.chmod(0o700)

    path = tmp_path / "main.py"
    path.write_bytes(b"original")

    with pytest.raises(StagingError):
        stage_file(
            tmp_path, "main.py", b"replacement",
            executable=False,
            maximum_bytes=100,
        )

    assert path.read_bytes() == b"original"


def test_symlink_rejected(tmp_path):
    tmp_path.chmod(0o700)

    target = tmp_path / "target"
    target.write_bytes(b"original")

    (tmp_path / "main.py").symlink_to(target)

    with pytest.raises(StagingError):
        stage_file(
            tmp_path, "main.py", b"replacement",
            executable=False,
            maximum_bytes=100,
        )

    assert target.read_bytes() == b"original"


def test_oversized_source(tmp_path):
    with pytest.raises(StagingError):
        stage_file(
            tmp_path, "main.py", b"12345",
            executable=False,
            maximum_bytes=4,
        )


def test_directory_owner(tmp_path):
    tmp_path.chmod(0o700)

    with pytest.raises(StagingError):
        verify_directory(
            tmp_path,
            uid=os.geteuid() + 1,
            mode=0o700,
        )


def test_directory_mode(tmp_path):
    tmp_path.chmod(0o777)

    with pytest.raises(StagingError):
        verify_directory(
            tmp_path,
            uid=os.geteuid(),
            mode=0o700,
        )


def test_directory_symlink(tmp_path):
    target = tmp_path / "target"
    target.mkdir(mode=0o700)

    link = tmp_path / "link"
    link.symlink_to(target)

    with pytest.raises(StagingError):
        verify_directory(
            link,
            uid=os.geteuid(),
            mode=0o700,
        )


def test_empty_cgroup(tmp_path):
    (tmp_path / "cgroup.events").write_text(
        "populated 0\nfrozen 0\n"
    )

    (tmp_path / "cgroup.procs").write_text("")

    verify_empty_cgroup(tmp_path)


@pytest.mark.parametrize("events,procs", [
    ("populated 1\n", ""),
    ("populated 0\n", "123\n"),
    ("frozen 0\n", ""),
    ("populated 0\npopulated 1\n", ""),
    ("populated invalid\n", ""),
])
def test_invalid_cgroup(tmp_path, events, procs):
    (tmp_path / "cgroup.events").write_text(events)
    (tmp_path / "cgroup.procs").write_text(procs)

    with pytest.raises(StagingError):
        verify_empty_cgroup(tmp_path)


def test_missing_cgroup(tmp_path):
    with pytest.raises(StagingError):
        verify_empty_cgroup(tmp_path / "missing")


def test_absent_path(tmp_path):
    verify_absent(tmp_path / "missing")


def test_existing_path(tmp_path):
    with pytest.raises(StagingError):
        verify_absent(tmp_path)


def test_dangling_symlink(tmp_path):
    path = tmp_path / "link"
    path.symlink_to(tmp_path / "missing")

    with pytest.raises(StagingError):
        verify_absent(path)
