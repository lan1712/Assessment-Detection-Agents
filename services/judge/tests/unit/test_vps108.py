import json
import os
import stat
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch
from sandbox import environment_verifier as e


class ProfileTests(unittest.TestCase):
    def test_profile_declared(self):
        self.assertTrue(hasattr(e, "VpsEnvironmentVerifier"), "MISSING_VPS_PROFILE")

    def setUp(self):
        self.uid = 999
        self.mount = dict(target=str(e.BOX_ROOT), source="/dev/loop0", fstype="ext4",
                          options="rw,nosuid,nodev,usrquota",
                          uuid="f612d724-9454-4aab-be73-c48db4f9e3d7")
        self.hashes = {
            e.ISOLATE: "aae753cd39022fb67eaf409eaa19456a9c865e75ceb2442ffdae01d9fc42e52a",
            e.CONFIG: "f48acc334499c011569bc637cb6ac30f4d692f87ec7ae6369273f1a9e6cf4ca5",
        }
        self.q = Mock()
        self.q.verify_empty.return_value = True
        self.q.verify_limits.return_value = True
        self.m = self.enterContext(patch.object(e, "os", wraps=os))
        self.m.getuid.return_value = self.m.geteuid.return_value = 999
        self.m.getgid.return_value = self.m.getegid.return_value = 986
        self.m.getgroups.return_value = [986, 987]
        self.enterContext(patch.object(e, "_sha256", side_effect=self.hashes.__getitem__))
        self.enterContext(patch.object(e, "_absent", return_value=True))
        self.enterContext(patch.object(e, "_trusted_ancestors", return_value=True))
        self.enterContext(patch.object(e, "_command", side_effect=lambda *a: json.dumps(
            {"filesystems": [self.mount]})))
        self.enterContext(patch.object(e.Path, "read_text", autospec=True,
            side_effect=lambda p: {"dev": "7:0", "backing_file": e.QUOTA_IMAGE}[p.name]))
        self.enterContext(patch.object(e.Path, "stat", return_value=SimpleNamespace(
            st_dev=os.makedev(7, 0))))
        self.enterContext(patch.object(e.Path, "lstat", autospec=True,
            side_effect=lambda p: SimpleNamespace(st_nlink=1, st_size=12, st_mode=stat.S_IFDIR)))
        self.enterContext(patch.object(e.Path, "iterdir", return_value=iter(())))
        self.enterContext(patch.object(e.EnvironmentVerifier, "_check_service", return_value=True))
        self.mode = 0o4750
        self.enterContext(patch.object(e, "_matches", side_effect=self.matches))

    def matches(self, path, kind, uid, gid, mode):
        expected = {
            e.STATE: (self.uid, 986, 0o700), e.METADATA: (self.uid, 986, 0o700),
            e.CAPTURE / "stderr.fifo": (self.uid, 165536, 0o620),
            e.BOX / "box": (self.uid, 986, 0o700),
            e.ISOLATE: (0, 987, self.mode),
        }
        return (uid, gid, mode) == expected.get(path, (uid, gid, mode))

    def vps(self):
        return e.VpsEnvironmentVerifier(quota=self.q)

    def test_vm_kept_separate(self):
        vm = e.EnvironmentVerifier(quota=self.q)
        self.assertFalse(vm.verify_environment())
        self.uid = self.m.getuid.return_value = self.m.geteuid.return_value = 996
        self.mount.update(uuid=e.QUOTA_UUID, options="rw,nosuid,nodev")
        self.hashes.update({e.ISOLATE: e.ISOLATE_SHA, e.CONFIG: e.CONFIG_SHA})
        self.assertTrue(vm.verify_environment())
        self.assertTrue(vm.verify_initialized())
        self.assertFalse(self.vps().verify_environment())

    def test_vps(self):
        v = self.vps()
        self.assertTrue(v.verify_idle())
        self.assertTrue(v.verify_initialized())
        self.assertTrue(v.verify_quota(disk_kib=32768, inode_limit=128))
        self.q.verify_limits.assert_called_once_with(disk_kib=32768, inode_limit=128)

    def test_rejections(self):
        v = self.vps()
        self.assertTrue(v.verify_environment())
        for obj, key, value in [
            (self.m.getuid, "return_value", 996), (self.m.geteuid, "return_value", 996),
            (self.m.getgid, "return_value", 0), (self.m.getgroups, "return_value", [986,987,27]),
            (self, "uid", 996), (self, "mode", 0o700), (self, "mode", 0o4755),
            (v, "_check_service", lambda: False),
        ]:
            with self.subTest(key=key, value=value), patch.object(obj, key, value):
                self.assertFalse(v.verify_environment())
        for item in (e.CONFIG, e.ISOLATE):
            with patch.dict(self.hashes, {item: "0"*64}):
                self.assertFalse(v.verify_environment())
        for change in [dict(uuid=e.QUOTA_UUID), dict(source="/dev/loop1"),
                       dict(options="rw,nosuid,nodev"), dict(options="ro,nodev,nosuid,usrquota")]:
            with patch.dict(self.mount, change):
                self.assertFalse(v.verify_environment())
        self.q.verify_empty.return_value = False
        self.assertFalse(v.verify_clean())
        self.q.verify_limits.side_effect = RuntimeError()
        self.assertFalse(v.verify_quota(disk_kib=32768, inode_limit=128))


if __name__ == "__main__":
    unittest.main()
