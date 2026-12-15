import stat
from types import SimpleNamespace
from unittest.mock import Mock, patch

import pytest

from execution.verdict import JudgeTechnicalError
from execution.test_runner import TestRunner

from sandbox.environment_verifier import (
    EnvironmentVerifier,
    _trusted_directory,
)


@pytest.mark.parametrize(
    "uid,mode,expected",
    [
        (0, stat.S_IFDIR | 0o755, True),
        (0, stat.S_IFDIR | 0o750, True),
        (996, stat.S_IFDIR | 0o755, False),
        (0, stat.S_IFDIR | 0o775, False),
        (0, stat.S_IFDIR | 0o757, False),
        (0, stat.S_IFLNK | 0o777, False),
        (0, stat.S_IFREG | 0o644, False),
    ],
)
def test_trusted_directory(uid, mode, expected):
    path = Mock()
    path.lstat.return_value = SimpleNamespace(
        st_uid=uid,
        st_mode=mode,
    )

    assert _trusted_directory(path) is expected


@pytest.mark.parametrize(
    "filesystem",
    ["ext4", "tmpfs", "cgroup", ""],
)
def test_reject_non_cgroup2(filesystem):
    verifier = EnvironmentVerifier(quota=Mock())

    with patch(
        "sandbox.environment_verifier._command",
        return_value=filesystem,
    ) as command:
        assert verifier._check_service() is False
        command.assert_called_once()


def test_technical_error_default_non_retryable():
    assert JudgeTechnicalError("failure").retryable is False


def test_explicit_retryable_error():
    assert JudgeTechnicalError(
        "busy", retryable=True
    ).retryable is True


def make_runner():
    return TestRunner(
        backend_factory=Mock(),
        judge_version="synthetic-test",
        compiler_versions={
            "cpp": "synthetic-cpp",
            "python": "synthetic-python",
        },
        isolate_version="synthetic-isolate",
    )


def test_busy_retryable():
    runner = make_runner()

    with patch("execution.test_runner._validate_request"):
        with runner._lock:
            with pytest.raises(JudgeTechnicalError) as error:
                runner.judge({})

    assert error.value.retryable is True
    runner._backend_factory.assert_not_called()


def test_quarantine_non_retryable():
    runner = make_runner()
    runner._blocked = True

    with patch("execution.test_runner._validate_request"):
        with pytest.raises(JudgeTechnicalError) as error:
            runner.judge({})

    assert error.value.retryable is False
    runner._backend_factory.assert_not_called()


def test_unavailable_non_retryable():
    runner = make_runner()

    with patch("execution.test_runner._validate_request"):
        with pytest.raises(JudgeTechnicalError) as error:
            runner.judge(
                {},
                readiness_check=lambda: False,
            )

    assert error.value.retryable is False
    runner._backend_factory.assert_not_called()
