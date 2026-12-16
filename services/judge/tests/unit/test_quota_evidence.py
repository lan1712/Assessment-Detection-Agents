import pytest

from sandbox.quota_evidence import (
    QuotaEvidenceError,
    parse_quota_evidence,
)


VALID = """DEVICE=/dev/loop0
SANDBOX_UID=165536
Q_GETFMT_RC=0
QUOTA_FORMAT=4
Q_GETINFO_RC=0
INFO_FLAGS=0x00010000
INFO_VALID=0x00000007
SYSTEM_QUOTA_FILE=YES
Q_GETQUOTA_RC=0
QUOTA_VALID=0x0000003f
BLOCK_SOFT_KIB=4096
BLOCK_HARD_KIB=4096
CURRENT_BYTES=0
INODE_SOFT=128
INODE_HARD=128
CURRENT_INODES=0
Q_XGETQSTAT_RC=0
QSTAT_FLAGS=0x0003
QSTAT_USER_ACCOUNTING=ON
QSTAT_USER_ENFORCEMENT=ON
Q_XGETQSTATV_RC=0
QSTATV_FLAGS=0x0003
QSTATV_USER_ACCOUNTING=ON
QSTATV_USER_ENFORCEMENT=ON
FINAL_FLAGS=0x0003
FINAL_USER_ACCOUNTING=ON
FINAL_USER_ENFORCEMENT=ON
"""


def test_valid_quota():
    evidence = parse_quota_evidence(VALID.encode())
    assert evidence.matches_limits(
        disk_kib=4096, inode_limit=128
    )
    assert evidence.is_empty()


def test_wrong_limits():
    evidence = parse_quota_evidence(VALID.encode())
    assert not evidence.matches_limits(
        disk_kib=8192, inode_limit=128
    )
    assert not evidence.matches_limits(
        disk_kib=4096, inode_limit=256
    )


def test_nonempty_quota():
    evidence = parse_quota_evidence(
        VALID.replace(
            "CURRENT_BYTES=0", "CURRENT_BYTES=1024"
        ).encode()
    )
    assert not evidence.is_empty()


@pytest.mark.parametrize("old,new", [
    ("DEVICE=/dev/loop0", "DEVICE=/dev/loop1"),
    ("SANDBOX_UID=165536", "SANDBOX_UID=0"),
    ("Q_GETQUOTA_RC=0", "Q_GETQUOTA_RC=-1"),
    ("Q_GETINFO_RC=0", "Q_GETINFO_RC=-1"),
    ("Q_GETFMT_RC=0", "Q_GETFMT_RC=-1"),
    ("Q_XGETQSTAT_RC=0", "Q_XGETQSTAT_RC=-1"),
    ("Q_XGETQSTATV_RC=0", "Q_XGETQSTATV_RC=-1"),
    ("SYSTEM_QUOTA_FILE=YES", "SYSTEM_QUOTA_FILE=NO"),
    ("FINAL_USER_ACCOUNTING=ON", "FINAL_USER_ACCOUNTING=OFF"),
    ("FINAL_USER_ENFORCEMENT=ON", "FINAL_USER_ENFORCEMENT=OFF"),
    ("QSTAT_FLAGS=0x0003", "QSTAT_FLAGS=0x0001"),
    ("QSTATV_FLAGS=0x0003", "QSTATV_FLAGS=0x0001"),
    ("FINAL_FLAGS=0x0003", "FINAL_FLAGS=0x0001"),
    ("QUOTA_VALID=0x0000003f", "QUOTA_VALID=0x00000000"),
    ("INFO_VALID=0x00000007", "INFO_VALID=0x00000000"),
    ("BLOCK_HARD_KIB=4096", "BLOCK_HARD_KIB=0"),
    ("INODE_HARD=128", "INODE_HARD=0"),
    ("CURRENT_BYTES=0", "CURRENT_BYTES=-1"),
    ("CURRENT_INODES=0", "CURRENT_INODES=abc"),
    ("BLOCK_SOFT_KIB=4096", "BLOCK_SOFT_KIB=8192"),
    ("INODE_SOFT=128", "INODE_SOFT=256"),
])
def test_invalid_evidence(old, new):
    with pytest.raises(QuotaEvidenceError):
        parse_quota_evidence(
            VALID.replace(old, new).encode()
        )


@pytest.mark.parametrize("data", [
    b"",
    b"\xff",
    b"x" * 16385,
    VALID.replace("CURRENT_BYTES=0\n", "").encode(),
    (VALID + "CURRENT_BYTES=1\n").encode(),
    (VALID + "ERROR: unexpected failure\n").encode(),
    (VALID + "\x00").encode(),
])
def test_malformed_evidence(data):
    with pytest.raises(QuotaEvidenceError):
        parse_quota_evidence(data)
