"""Offline synthetic marker reconciliation, never native execution."""
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from sandbox.ide_recovery import _MARKER, _verified_stale_state
from sandbox.environment_verifier import EnvironmentVerifier


class TestStaleMarkers(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.state = Path(tmp.name)
        self.state.chmod(0o700)
        self.layout = SimpleNamespace(state=self.state, box_id=1)
        self.verifier = SimpleNamespace(verify_recovery_clean=Mock(return_value=True),
                                        verify_pool_idle=Mock(return_value=True))

    def marker(self, name, content=_MARKER):
        path = self.state / name
        path.write_bytes(content)
        path.chmod(0o600)
        return path

    def test_exact_markers_cleared_before_release(self):
        self.marker("active")
        self.marker("quarantine")
        with _verified_stale_state(self.layout, self.verifier) as confirmed:
            self.assertTrue(confirmed)
            self.assertEqual(list(self.state.iterdir()), [])
        self.verifier.verify_pool_idle.assert_called_once()

    def test_physical_dirty_preserves_markers(self):
        marker = self.marker("active")
        self.verifier.verify_recovery_clean.return_value = False
        with self.assertRaises(RuntimeError):
            with _verified_stale_state(self.layout, self.verifier):
                self.fail()
        self.assertTrue(marker.exists())
        self.verifier.verify_pool_idle.assert_not_called()

    def test_unknown_entries_or_invalid_marker_preserved(self):
        active = self.marker("active")
        unknown = self.marker("other")
        with self.assertRaises(RuntimeError):
            with _verified_stale_state(self.layout, self.verifier):
                self.fail()
        self.assertTrue(active.exists() and unknown.exists())
        unknown.unlink()
        invalid = self.marker("quarantine", b"invalid")
        with self.assertRaises(RuntimeError):
            with _verified_stale_state(self.layout, self.verifier):
                self.fail()
        self.assertEqual(invalid.read_bytes(), b"invalid")
        self.assertTrue(active.exists())

    def test_symlink_never_removed(self):
        target = self.marker("active")
        link = self.state / "quarantine"
        link.symlink_to(target)
        with self.assertRaises(OSError):
            with _verified_stale_state(self.layout, self.verifier):
                self.fail()
        self.assertTrue(link.is_symlink() and target.exists())

    def test_final_readiness_failure_quarantines(self):
        self.marker("active")
        self.verifier.verify_pool_idle.return_value = False
        with self.assertRaises(RuntimeError):
            with _verified_stale_state(self.layout, self.verifier):
                self.fail()
        self.assertEqual((self.state / "quarantine").read_bytes(), _MARKER)

    def test_ledger_publication_failure_quarantines(self):
        self.marker("active")
        with self.assertRaises(OSError):
            with _verified_stale_state(self.layout, self.verifier):
                raise OSError("synthetic write failure")
        self.assertEqual((self.state / "quarantine").read_bytes(), _MARKER)

    def test_physical_verifier_does_not_skip_quota_or_idle(self):
        verifier = EnvironmentVerifier(quota=Mock())
        with patch.object(verifier, "_check_environment", return_value=True) as env, \
                patch.object(verifier, "_check_idle", return_value=True) as idle:
            verifier._quota.verify_empty.return_value = True
            self.assertTrue(verifier.verify_recovery_clean())
            env.assert_called_once_with(allow_stale_markers=True)
            verifier._quota.verify_empty.return_value = False
            self.assertFalse(verifier.verify_recovery_clean())
            verifier._quota.verify_empty.return_value = True
            idle.return_value = False
            self.assertFalse(verifier.verify_recovery_clean())
