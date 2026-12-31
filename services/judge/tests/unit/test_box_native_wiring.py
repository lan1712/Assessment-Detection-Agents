"""Mocked native wiring: never launch Isolate or execute submissions."""
import stat
import unittest
from unittest.mock import MagicMock, call, patch
from sandbox.box_layout import BoxLayout
from sandbox.isolate_commands import IsolateCommands
from sandbox import environment_verifier as env
from sandbox import linux_operations as ops
from sandbox import linux_process_execution as proc
from sandbox import native_runtime_factory as factory
from sandbox.language_adapters import get_language_adapter
from sandbox.resource_profiles import get_resource_profile


class TestBoxNativeWiring(unittest.TestCase):
    def test_second_box_commands_keep_limits(self):
        first, second = IsolateCommands(0), IsolateCommands(1)
        self.assertEqual(second.cleanup()[2], "--box-id=1")
        for phase in ("prepare", "run"):
            argv = []
            for cmd in (first, second):
                layout = BoxLayout(cmd.box_id)
                argv.append(cmd.execute(
                    language="cpp", profile_name="cpp-v1", phase=phase,
                    metadata_path=str(layout.metadata_path),
                    capture_directory=str(layout.capture),
                ))
            def normalize(args):
                return tuple(x for x in args if not x.startswith(
                    ("--box-id=", "--meta=", "--dir=/judge-output=")))
            self.assertEqual(normalize(argv[0]), normalize(argv[1]))

    @patch.object(proc.subprocess, "Popen")
    def test_control_rejects_cross_box_command(self, launch):
        with self.assertRaises(proc.LinuxProcessError):
            proc.run_control(IsolateCommands(1).cleanup())
        with self.assertRaises(proc.LinuxProcessError):
            proc.run_control(IsolateCommands(0).cleanup(), box_id=1)
        launch.assert_not_called()

    @patch.object(proc.subprocess, "Popen")
    def test_control_box_one_launch_is_fixed(self, launch):
        launch.return_value.wait.return_value = 0
        argv = IsolateCommands(1).init(disk_kib=32768, inode_limit=128)
        proc.run_control(argv, box_id=1)
        self.assertEqual(launch.call_args.args[0], argv)
        self.assertFalse(launch.call_args.kwargs["shell"])

    @patch.object(proc.subprocess, "Popen")
    def test_second_box_rejects_first_box_capture(self, launch):
        layout = BoxLayout(0)
        with self.assertRaises(proc.LinuxProcessError):
            proc.execute_phase(
                adapter=get_language_adapter("cpp"),
                profile=get_resource_profile("cpp", "cpp-v1"),
                phase="prepare", stdin=b"",
                metadata_path=layout.metadata_path,
                capture_directory=layout.capture,
                box_id=1,
            )
        launch.assert_not_called()

    @patch.object(proc.subprocess, "Popen")
    def test_first_box_rejects_second_box_capture(self, launch):
        layout = BoxLayout(1)
        with self.assertRaises(proc.LinuxProcessError):
            proc.execute_phase(
                adapter=get_language_adapter("cpp"),
                profile=get_resource_profile("cpp", "cpp-v1"),
                phase="prepare", stdin=b"",
                metadata_path=layout.metadata_path,
                capture_directory=layout.capture,
            )
        launch.assert_not_called()

    def test_subid_mapping_must_match_both_files(self):
        verifier = env.EnvironmentVerifier(box_id=1)
        with (
            patch.object(env, "_trusted_ancestors", return_value=True),
            patch.object(env.Path, "lstat") as info,
            patch.object(env.Path, "read_text") as read,
        ):
            info.return_value.st_mode = stat.S_IFREG | 0o644
            info.return_value.st_uid = 0
            read.return_value = "isolate:165536:65536\n"
            self.assertTrue(verifier._check_subids())
            read.side_effect = ["isolate:165536:65536\n", "isolate:165537:65536\n"]
            self.assertFalse(verifier._check_subids())

    def test_factory_passes_explicit_box_id(self):
        guard, verifier = MagicMock(), MagicMock()
        mocks = {}
        for name in ("NativeLinuxOperations", "LinuxRuntimeDriver",
                     "IsolateRuntimeTransport", "IsolateSandboxRunner"):
            mocks[name] = self.enterContext(patch.object(factory, name))
        create = factory.NativeRuntimeFactory(
            guard_factory=guard, verifier_factory=verifier,
            inode_limit=128, box_id=1,
        )
        create()
        guard.assert_called_once_with()
        verifier.assert_called_once_with()
        mocks["NativeLinuxOperations"].assert_called_once_with(
            verifier=verifier.return_value, box_id=1,
        )

    def test_vps_does_not_enable_second_box(self):
        with self.assertRaises(ValueError):
            env.VpsEnvironmentVerifier(box_id=1)

    def test_pool_idle_rejects_active_markers(self):
        verifier = env.EnvironmentVerifier(box_id=1, quota=MagicMock())
        layout = BoxLayout(1)
        with patch.object(verifier, "verify_idle", return_value=True):
            with patch.object(env, "_absent", return_value=False) as absent:
                self.assertFalse(verifier.verify_pool_idle())
                absent.assert_called_once_with(layout.state / "active")
            with patch.object(env, "_absent", return_value=True):
                self.assertTrue(verifier.verify_pool_idle())

    def test_slot_one_environment_uses_own_fifo_and_state(self):
        layout = BoxLayout(1)
        verifier = env.EnvironmentVerifier(box_id=1, quota=MagicMock())
        with (
            patch.object(env, "os") as os,
            patch.object(env, "_trusted_ancestors", return_value=True),
            patch.object(env, "_matches", return_value=True) as matches,
            patch.object(env, "_absent", return_value=True),
            patch.object(env, "_sha256", side_effect=lambda p: {
                env.ISOLATE: env.ISOLATE_SHA, env.CONFIG: env.CONFIG_SHA
            }[p]),
            patch.object(env.Path, "lstat") as info,
            patch.object(verifier, "_check_mount", return_value=True),
            patch.object(verifier, "_check_service", return_value=True),
            patch.object(verifier, "_check_subids", return_value=True),
        ):
            os.getuid.return_value = os.geteuid.return_value = 996
            os.getgid.return_value = os.getegid.return_value = 986
            os.getgroups.return_value = [986, 987]
            info.return_value.st_nlink = 1
            self.assertTrue(verifier.verify_environment())
            matches.assert_any_call(layout.fifo, stat.S_IFIFO, 996, 165537, 0o620)
            matches.assert_any_call(layout.state, stat.S_IFDIR, 996, 986, 0o700)

    def test_operations_reject_wrong_verifier(self):
        with self.assertRaises(ValueError):
            ops.NativeLinuxOperations(verifier=env.EnvironmentVerifier(), box_id=1)

    def test_operations_use_slot_one_resources_end_to_end(self):
        layout = BoxLayout(1)
        verifier = MagicMock()
        verifier.box_id = 1
        for name in ("verify_environment", "verify_idle", "verify_initialized",
                     "verify_quota", "verify_clean"):
            getattr(verifier, name).return_value = True
        mocked = {}
        for name in ("run_control", "stage_file", "execute_phase", "verify_directory",
                     "verify_empty_cgroup", "verify_absent", "read_artifact", "read_metadata"):
            mocked[name] = self.enterContext(patch.object(ops, name))
        unlink = self.enterContext(patch.object(ops.os, "unlink"))
        adapter = get_language_adapter("cpp")
        profile = get_resource_profile("cpp", "cpp-v1")
        instance = ops.NativeLinuxOperations(verifier=verifier, box_id=1)
        instance.verify_idle()
        instance.initialize(limits=profile.prepare, inode_limit=128)
        instance.verify_quota(limits=profile.prepare, inode_limit=128)
        instance.stage(adapter=adapter, source=b"synthetic", artifact=None)
        instance.execute(adapter=adapter, profile=profile, phase="prepare", stdin=b"")
        instance.verify_empty_cgroup()
        instance.extract_artifact(adapter=adapter, maximum_bytes=1024)
        instance.cleanup()
        instance.verify_clean()
        self.assertEqual(mocked["stage_file"].call_args.args[0], layout.box_directory)
        self.assertEqual(mocked["execute_phase"].call_args.kwargs["metadata_path"], layout.metadata_path)
        self.assertEqual(mocked["execute_phase"].call_args.kwargs["capture_directory"], layout.capture)
        self.assertEqual(mocked["execute_phase"].call_args.kwargs["box_id"], 1)
        self.assertEqual(mocked["verify_empty_cgroup"].call_args.args[0], layout.cgroup)
        self.assertEqual(mocked["read_artifact"].call_args.args[0], layout.box_directory / adapter.artifact_name)
        self.assertEqual(mocked["run_control"].call_args_list, [
            call(IsolateCommands(1).init(
                disk_kib=profile.prepare.disk_kib, inode_limit=128,
            ), box_id=1),
            call(IsolateCommands(1).cleanup(), box_id=1),
        ])
        unlink.assert_called_once_with(layout.metadata_path)


if __name__ == "__main__":
    unittest.main()
