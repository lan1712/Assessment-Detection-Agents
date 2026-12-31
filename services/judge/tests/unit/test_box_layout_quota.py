"""Offline tests of fixed layout and quota identity; no privileged execution."""
import subprocess
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

from sandbox.box_layout import BoxLayout
from sandbox.quota_evidence import QuotaEvidenceError, parse_quota_evidence
from sandbox.quota_reader import read_quota_evidence
from sandbox.quota_verifier import QuotaVerifier


def evidence_bytes(uid):
    return f"""DEVICE=/dev/loop0
SANDBOX_UID={uid}
Q_GETFMT_RC=0
QUOTA_FORMAT=4
Q_GETINFO_RC=0
INFO_FLAGS=0x00010000
INFO_VALID=0x00000007
SYSTEM_QUOTA_FILE=YES
Q_GETQUOTA_RC=0
QUOTA_VALID=0x0000003f
BLOCK_SOFT_KIB=32768
BLOCK_HARD_KIB=32768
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
""".encode("ascii")


class TestBoxLayoutQuota(unittest.TestCase):
    def test_layout_preserves_box_zero(self):
        layout = BoxLayout(0)
        self.assertEqual(layout.runtime, Path("/var/lib/judge-runtime"))
        self.assertEqual(layout.box_directory, Path("/var/local/lib/isolate/0/box"))
        self.assertEqual(layout.sandbox_uid, 165536)
        self.assertEqual(layout.sandbox_gid, 165536)
        self.assertEqual(layout.quota_helper, "/usr/local/libexec/judge-quota-state-probe")

    def test_two_layouts_have_distinct_resources(self):
        first, second = BoxLayout(0), BoxLayout(1)
        self.assertEqual(second.sandbox_uid, 165537)
        self.assertEqual(second.sandbox_gid, 165537)
        self.assertEqual(second.runtime, Path("/var/lib/judge-runtime/box-1"))
        for name in ("box_directory", "state", "metadata_path", "fifo",
                     "lifecycle_lock", "isolate_lock", "cgroup", "quota_helper"):
            self.assertNotEqual(getattr(first, name), getattr(second, name))

    def test_layout_rejects_arbitrary_box(self):
        for value in (False, True, -1, 2, "1", 1.0, None):
            with self.subTest(value=value), self.assertRaises(ValueError):
                BoxLayout(value)

    def test_wrong_uid_rejected_in_both_directions(self):
        for box, uid in ((0, 165537), (1, 165536)):
            with self.subTest(box=box), self.assertRaises(QuotaEvidenceError):
                parse_quota_evidence(evidence_bytes(uid), box_id=box)

    def test_matches_uid_and_limits(self):
        for box in (0, 1):
            evidence = parse_quota_evidence(evidence_bytes(165536 + box), box_id=box)
            self.assertEqual(evidence.sandbox_uid, 165536 + box)
            self.assertTrue(evidence.is_empty())
            self.assertTrue(evidence.matches_limits(disk_kib=32768, inode_limit=128))

    def test_box_one_requires_accounting_and_enforcement(self):
        for field in (b"FINAL_USER_ACCOUNTING", b"FINAL_USER_ENFORCEMENT"):
            with self.assertRaises(QuotaEvidenceError):
                parse_quota_evidence(
                    evidence_bytes(165537).replace(field + b"=ON", field + b"=OFF"),
                    box_id=1,
                )

    @patch("sandbox.quota_reader.subprocess.run")
    def test_box_one_uses_only_fixed_no_argument_helper(self, run):
        run.return_value = subprocess.CompletedProcess([], 0, evidence_bytes(165537), b"")
        self.assertEqual(read_quota_evidence(box_id=1).sandbox_uid, 165537)
        self.assertEqual(run.call_args.args[0], (
            "/usr/bin/sudo", "-n", "--",
            "/usr/local/libexec/judge-quota-state-probe-box1",
        ))
        self.assertFalse(run.call_args.kwargs["shell"])

    @patch("sandbox.quota_reader.subprocess.run")
    def test_box_zero_cannot_return_box_one_evidence(self, run):
        run.return_value = subprocess.CompletedProcess([], 0, evidence_bytes(165537), b"")
        with self.assertRaises(QuotaEvidenceError):
            read_quota_evidence()

    def test_verifier_is_bound_to_uid(self):
        evidence = parse_quota_evidence(evidence_bytes(165537), box_id=1)
        self.assertFalse(QuotaVerifier(reader=lambda: evidence).verify_empty())
        self.assertTrue(QuotaVerifier(reader=lambda: evidence, box_id=1).verify_empty())
        dirty = replace(evidence, current_inodes=1)
        self.assertFalse(QuotaVerifier(reader=lambda: dirty, box_id=1).verify_empty())

    @patch("sandbox.quota_reader.subprocess.run")
    def test_bad_box_never_invokes_sudo(self, run):
        for value in (True, -1, 2, "1"):
            with self.assertRaises(ValueError):
                read_quota_evidence(box_id=value)
        run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
