from unittest.mock import Mock

import pytest

from sandbox.quota_evidence import QuotaEvidence
from sandbox.quota_verifier import QuotaVerifier


def evidence(*, used_bytes=0, used_inodes=0):
    return QuotaEvidence(
        block_soft_kib=4096,
        block_hard_kib=4096,
        inode_soft=128,
        inode_hard=128,
        current_bytes=used_bytes,
        current_inodes=used_inodes,
    )


def test_empty_quota():
    reader = Mock(return_value=evidence())
    verifier = QuotaVerifier(reader=reader)
    assert verifier.verify_empty() is True
    reader.assert_called_once_with()


@pytest.mark.parametrize("used_bytes,used_inodes", [
    (1, 0),
    (0, 1),
    (1024, 2),
])
def test_nonempty_quota(used_bytes, used_inodes):
    verifier = QuotaVerifier(
        reader=lambda: evidence(
            used_bytes=used_bytes,
            used_inodes=used_inodes,
        )
    )
    assert verifier.verify_empty() is False


def test_matching_limits():
    verifier = QuotaVerifier(reader=evidence)
    assert verifier.verify_limits(
        disk_kib=4096, inode_limit=128
    ) is True


def test_active_quota_allows_usage():
    verifier = QuotaVerifier(
        reader=lambda: evidence(
            used_bytes=1024, used_inodes=2
        )
    )
    assert verifier.verify_limits(
        disk_kib=4096, inode_limit=128
    ) is True


@pytest.mark.parametrize("disk,inodes", [
    (8192, 128),
    (4096, 256),
    (0, 128),
    (4096, 0),
    (True, 128),
    (4096, True),
])
def test_invalid_limits(disk, inodes):
    verifier = QuotaVerifier(reader=evidence)
    assert verifier.verify_limits(
        disk_kib=disk, inode_limit=inodes
    ) is False


@pytest.mark.parametrize("result", [
    None, True, {}, b"fake",
])
def test_invalid_reader_result(result):
    verifier = QuotaVerifier(
        reader=lambda: result
    )
    assert verifier.verify_empty() is False
    assert verifier.verify_limits(
        disk_kib=4096, inode_limit=128
    ) is False


def test_reader_failure():
    reader = Mock(side_effect=PermissionError)
    verifier = QuotaVerifier(reader=reader)

    assert verifier.verify_empty() is False
    assert verifier.verify_limits(
        disk_kib=4096, inode_limit=128
    ) is False


def test_no_cached_evidence():
    reader = Mock(side_effect=[
        evidence(),
        evidence(used_bytes=1024),
    ])
    verifier = QuotaVerifier(reader=reader)

    assert verifier.verify_empty() is True
    assert verifier.verify_empty() is False
    assert reader.call_count == 2


def test_invalid_reader():
    with pytest.raises(TypeError):
        QuotaVerifier(reader=None)
