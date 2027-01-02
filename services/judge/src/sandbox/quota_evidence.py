"""Validate evidence from the trusted Linux quota probe."""

from dataclasses import dataclass
import re

from sandbox.box_layout import BoxLayout


class QuotaEvidenceError(RuntimeError):
    """Missing, malformed or unsafe quota evidence."""


@dataclass(frozen=True, slots=True)
class QuotaEvidence:
    block_soft_kib: int
    block_hard_kib: int
    inode_soft: int
    inode_hard: int
    current_bytes: int
    current_inodes: int
    sandbox_uid: int = 165536

    def matches_limits(
        self, *, disk_kib: int, inode_limit: int
    ) -> bool:
        return (
            type(disk_kib) is int
            and type(inode_limit) is int
            and disk_kib > 0
            and inode_limit > 0
            and self.block_soft_kib == disk_kib
            and self.block_hard_kib == disk_kib
            and self.inode_soft == inode_limit
            and self.inode_hard == inode_limit
        )

    def is_empty(self) -> bool:
        return (
            self.current_bytes == 0
            and self.current_inodes == 0
        )


def parse_quota_evidence(data: bytes, *, box_id=0) -> QuotaEvidence:
    layout = BoxLayout(box_id)
    if type(data) is not bytes or not 0 < len(data) <= 16384:
        raise QuotaEvidenceError("Invalid evidence size")

    try:
        text = data.decode("ascii")
    except UnicodeDecodeError as exc:
        raise QuotaEvidenceError("Invalid encoding") from exc

    if "\x00" in text:
        raise QuotaEvidenceError("Invalid evidence content")

    fields: dict[str, str] = {}

    for line in text.splitlines():
        if not line:
            continue

        if re.fullmatch(r"=== [A-Za-z0-9_ ]+ ===", line):
            continue

        match = re.fullmatch(r"([A-Z0-9_]+)=(.+)", line)

        if match is None:
            raise QuotaEvidenceError("Malformed quota field")

        key, value = match.groups()

        if key in fields:
            raise QuotaEvidenceError("Duplicate quota field")

        fields[key] = value

    expected = {
        "DEVICE": "/dev/loop0",
        "SANDBOX_UID": str(layout.sandbox_uid),
        "Q_GETFMT_RC": "0",
        "QUOTA_FORMAT": "4",
        "Q_GETINFO_RC": "0",
        "SYSTEM_QUOTA_FILE": "YES",
        "Q_GETQUOTA_RC": "0",
        "Q_XGETQSTAT_RC": "0",
        "Q_XGETQSTATV_RC": "0",
        "QSTAT_USER_ACCOUNTING": "ON",
        "QSTAT_USER_ENFORCEMENT": "ON",
        "QSTATV_USER_ACCOUNTING": "ON",
        "QSTATV_USER_ENFORCEMENT": "ON",
        "FINAL_USER_ACCOUNTING": "ON",
        "FINAL_USER_ENFORCEMENT": "ON",
    }

    for key, value in expected.items():
        if fields.get(key) != value:
            raise QuotaEvidenceError(
                f"Invalid quota evidence: {key}"
            )

    def hexadecimal(key: str) -> int:
        value = fields.get(key, "")
        if not re.fullmatch(r"0x[0-9a-fA-F]{1,8}", value):
            raise QuotaEvidenceError(
                f"Invalid hexadecimal field: {key}"
            )
        return int(value, 16)

    if hexadecimal("INFO_VALID") & 0x07 != 0x07:
        raise QuotaEvidenceError("Incomplete quota info")

    if hexadecimal("QUOTA_VALID") & 0x3F != 0x3F:
        raise QuotaEvidenceError("Incomplete quota limits")

    if hexadecimal("INFO_FLAGS") & 0x10000 == 0:
        raise QuotaEvidenceError("Missing system quota flag")

    flags = [
        hexadecimal(key)
        for key in (
            "QSTAT_FLAGS",
            "QSTATV_FLAGS",
            "FINAL_FLAGS",
        )
    ]

    if len(set(flags)) != 1 or flags[0] & 0x03 != 0x03:
        raise QuotaEvidenceError("Quota enforcement mismatch")

    def number(key: str) -> int:
        value = fields.get(key, "")

        if not re.fullmatch(r"[0-9]{1,20}", value):
            raise QuotaEvidenceError(
                f"Invalid numeric field: {key}"
            )

        result = int(value)

        if result > 2**64 - 1:
            raise QuotaEvidenceError("Quota field overflow")

        return result

    evidence = QuotaEvidence(
        block_soft_kib=number("BLOCK_SOFT_KIB"),
        block_hard_kib=number("BLOCK_HARD_KIB"),
        inode_soft=number("INODE_SOFT"),
        inode_hard=number("INODE_HARD"),
        current_bytes=number("CURRENT_BYTES"),
        current_inodes=number("CURRENT_INODES"),
        sandbox_uid=layout.sandbox_uid,
    )

    if not (
        0 < evidence.block_soft_kib <= evidence.block_hard_kib
        and 0 < evidence.inode_soft <= evidence.inode_hard
    ):
        raise QuotaEvidenceError("Unsafe quota limits")

    return evidence
