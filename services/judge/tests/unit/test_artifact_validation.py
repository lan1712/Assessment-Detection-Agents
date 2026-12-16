import os

import pytest

from sandbox.artifact_validation import (
    ArtifactError,
    read_artifact,
)


def test_regular_artifact(tmp_path):
    path = tmp_path / "main"
    path.write_bytes(b"synthetic artifact")
    path.chmod(0o700)

    assert read_artifact(
        path,
        maximum_bytes=1024,
        expected_uid=os.getuid(),
    ) == b"synthetic artifact"


def test_exact_size_limit(tmp_path):
    path = tmp_path / "main"
    path.write_bytes(b"A" * 1024)
    path.chmod(0o700)

    assert len(read_artifact(
        path,
        maximum_bytes=1024,
        expected_uid=os.getuid(),
    )) == 1024


@pytest.mark.parametrize(
    "kind",
    [
        "missing",
        "empty",
        "oversized",
        "directory",
        "symlink",
        "fifo",
        "hardlink",
        "nonexecutable",
        "setuid",
        "wrong_owner",
    ],
)
def test_invalid_artifacts(tmp_path, kind):
    path = tmp_path / "main"
    owner = os.getuid()

    if kind == "directory":
        path.mkdir()

    elif kind == "fifo":
        os.mkfifo(path)

    elif kind == "symlink":
        target = tmp_path / "target"
        target.write_bytes(b"target")
        path.symlink_to(target)

    elif kind == "hardlink":
        target = tmp_path / "target"
        target.write_bytes(b"target")
        target.chmod(0o700)
        os.link(target, path)

    elif kind != "missing":
        data = (
            b""
            if kind == "empty"
            else b"A" * 1025
            if kind == "oversized"
            else b"artifact"
        )

        path.write_bytes(data)
        path.chmod(0o700)

        if kind == "nonexecutable":
            path.chmod(0o600)

        if kind == "setuid":
            path.chmod(0o4700)

        if kind == "wrong_owner":
            owner += 1

    with pytest.raises(ArtifactError):
        read_artifact(
            path,
            maximum_bytes=1024,
            expected_uid=owner,
        )


@pytest.mark.parametrize(
    "limit",
    [0, -1, True, None],
)
def test_invalid_artifact_limit(tmp_path, limit):
    with pytest.raises(ValueError):
        read_artifact(
            tmp_path / "main",
            maximum_bytes=limit,
            expected_uid=os.getuid(),
        )
