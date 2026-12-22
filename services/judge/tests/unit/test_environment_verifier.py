from unittest.mock import Mock, patch

import pytest

from sandbox.environment_verifier import EnvironmentVerifier


@pytest.fixture
def verifier():
    quota = Mock()
    quota.verify_empty.return_value = True
    quota.verify_limits.return_value = True
    return EnvironmentVerifier(quota=quota)


def test_environment(verifier):
    with patch.object(
        verifier, "_check_environment", return_value=True
    ):
        assert verifier.verify_environment() is True


def test_environment_failure(verifier):
    with patch.object(
        verifier, "_check_environment",
        side_effect=PermissionError,
    ):
        assert verifier.verify_environment() is False


@pytest.mark.parametrize("environment,idle,empty,expected", [
    (True, True, True, True),
    (False, True, True, False),
    (True, False, True, False),
    (True, True, False, False),
])
def test_idle(verifier, environment, idle, empty, expected):
    verifier._quota.verify_empty.return_value = empty

    with (
        patch.object(
            verifier, "verify_environment",
            return_value=environment,
        ),
        patch.object(
            verifier, "_check_idle",
            return_value=idle,
        ),
    ):
        assert verifier.verify_idle() is expected
        assert verifier.verify_clean() is expected


@pytest.mark.parametrize("environment,initialized,expected", [
    (True, True, True),
    (True, False, False),
    (False, True, False),
])
def test_initialized(
    verifier, environment, initialized, expected
):
    with (
        patch.object(
            verifier, "verify_environment",
            return_value=environment,
        ),
        patch.object(
            verifier, "_check_initialized",
            return_value=initialized,
        ),
    ):
        assert verifier.verify_initialized() is expected


@pytest.mark.parametrize("environment,quota,expected", [
    (True, True, True),
    (True, False, False),
    (False, True, False),
])
def test_quota(verifier, environment, quota, expected):
    verifier._quota.verify_limits.return_value = quota

    with patch.object(
        verifier, "verify_environment",
        return_value=environment,
    ):
        assert verifier.verify_quota(
            disk_kib=4096,
            inode_limit=128,
        ) is expected

    if environment:
        verifier._quota.verify_limits.assert_called_once_with(
            disk_kib=4096,
            inode_limit=128,
        )
    else:
        verifier._quota.verify_limits.assert_not_called()


def test_idle_exception(verifier):
    with (
        patch.object(
            verifier, "verify_environment", return_value=True
        ),
        patch.object(
            verifier, "_check_idle", side_effect=OSError
        ),
    ):
        assert verifier.verify_idle() is False


def test_initialized_exception(verifier):
    with (
        patch.object(
            verifier, "verify_environment", return_value=True
        ),
        patch.object(
            verifier, "_check_initialized",
            side_effect=OSError,
        ),
    ):
        assert verifier.verify_initialized() is False
