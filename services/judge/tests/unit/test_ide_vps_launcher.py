"""Synthetic tests only: no systemd, quota, sandbox or HTTP launch."""
import importlib.util
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from sandbox import environment_verifier as env, native_box_pool
from sandbox.box_layout import BoxLayout

LAUNCHER = Path(__file__).resolve().parents[2] / "deploy/native/ide_vps_entrypoint.py"


def load_launcher():
    # Only the trusted file-reader helper is imported; no VM entrypoint execution.
    import sys
    with patch.object(sys, "path", [str(LAUNCHER.parent), *sys.path]):
        spec = importlib.util.spec_from_file_location("ide_vps_entrypoint_test", LAUNCHER)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module


def unit_state(active="inactive", load="loaded", rc=0):
    return SimpleNamespace(returncode=rc, stdout=(
        f"LoadState={load}\nActiveState={active}\n".encode()), stderr=b"")


class TestCutoverGate(unittest.TestCase):
    def test_every_old_unit_must_be_stopped(self):
        with patch.object(env.subprocess, "run", return_value=unit_state()) as call:
            self.assertTrue(env.vps_ide_cutover_confirmed())
        self.assertEqual([c.args[0][2] for c in call.call_args_list],
                         ["judge-native.service", "judge-qa114-supervisor-7P46zBr3.service",
                          "judge-private-proxy.socket"])

    def test_allow_absent_transient_supervisor_only(self):
        with patch.object(env.subprocess, "run", side_effect=[
            unit_state(), unit_state(load="not-found", rc=1), unit_state(),
        ]):
            self.assertTrue(env.vps_ide_cutover_confirmed())
        for position in (0, 2):
            states = [unit_state(), unit_state(), unit_state()]
            states[position] = unit_state(load="not-found", rc=1)
            with patch.object(env.subprocess, "run", side_effect=states):
                self.assertFalse(env.vps_ide_cutover_confirmed())

    def test_denies_active_or_uncertain_state(self):
        for position in range(3):
            for state in ("active", "activating", "deactivating", "failed", "unknown"):
                with self.subTest(position=position, state=state):
                    states = [unit_state(), unit_state(), unit_state()]
                    states[position] = unit_state(active=state)
                    with patch.object(env.subprocess, "run", side_effect=states):
                        self.assertFalse(env.vps_ide_cutover_confirmed())
        for result in (SimpleNamespace(returncode=0, stdout=b"", stderr=b""),
                       SimpleNamespace(returncode=0, stdout=b"ActiveState=inactive", stderr=b"error"),
                       unit_state(rc=2)):
            with patch.object(env.subprocess, "run", return_value=result):
                self.assertFalse(env.vps_ide_cutover_confirmed())
        with patch.object(env.subprocess, "run", side_effect=OSError):
            self.assertFalse(env.vps_ide_cutover_confirmed())


class TestVpsIdeProfile(unittest.TestCase):
    def test_legacy_profile_unchanged(self):
        with self.assertRaises(ValueError):
            env.VpsEnvironmentVerifier(box_id=1)
        for box in (0, 1):
            v = env.VpsIdeEnvironmentVerifier(box_id=box)
            self.assertEqual(v.box_id, box)
            self.assertEqual(v._uid, 999)
            self.assertEqual(v._iso_hash, env.VpsEnvironmentVerifier._iso_hash)
            self.assertEqual(v._config_hash, env.VpsEnvironmentVerifier._config_hash)
            self.assertEqual(v._uuid, env.VpsEnvironmentVerifier._uuid)

    def test_vps_checks_both_slots_and_cutover(self):
        for box in (0, 1):
            v = env.VpsIdeEnvironmentVerifier(box_id=box)
            with (patch.object(env.os, "uname", return_value=SimpleNamespace(nodename="vpsre-4554655633")),
                  patch.object(env, "_command", return_value="kvm"),
                  patch.object(env, "vps_ide_cutover_confirmed", return_value=True) as cutover,
                  patch.object(v, "_check_subids", return_value=True) as subids,
                  patch.object(env.VpsEnvironmentVerifier, "_check_environment", return_value=True) as base):
                self.assertTrue(v.verify_environment())
                subids.assert_called_once()
                base.assert_called_once_with(allow_stale_markers=False)
                cutover.return_value = False
                self.assertFalse(v.verify_environment())
                cutover.return_value = True
                subids.return_value = False
                self.assertFalse(v.verify_environment())

    def test_profile_rejects_wrong_platform(self):
        v = env.VpsIdeEnvironmentVerifier(box_id=1)
        with patch.object(env.os, "uname", return_value=SimpleNamespace(nodename="judge-mvp")):
            self.assertFalse(v.verify_environment())
        with (patch.object(env.os, "uname", return_value=SimpleNamespace(nodename="vpsre-4554655633")),
              patch.object(env, "_command", return_value="oracle")):
            self.assertFalse(v.verify_environment())

    def test_explicit_pool_binds_vps_verifier_to_both_slots(self):
        verifiers = [Mock(), Mock()]
        runners = [Mock(), Mock()]
        with (patch.object(native_box_pool, "VpsIdeEnvironmentVerifier",
                           side_effect=lambda *, box_id: verifiers[box_id]) as vps,
              patch.object(native_box_pool, "EnvironmentVerifier") as vm,
              patch("execution.test_runner.TestRunner", side_effect=runners) as runner):
            native_box_pool.make_vps_ide_pool_runner(
                judge_version="synthetic", compiler_versions={"cpp": "fake", "python": "fake"},
                isolate_version="2.7")
            for box, call in enumerate(runner.call_args_list):
                factory = call.kwargs["backend_factory"]
                self.assertEqual(factory._layout, BoxLayout(box))
                self.assertIs(factory._verifier_factory(), verifiers[box])
                self.assertEqual(factory._guard_factory()._lock_path, BoxLayout(box).lifecycle_lock)
            self.assertEqual([c.kwargs["box_id"] for c in vps.call_args_list], [0, 1, 0, 1])
            vm.assert_not_called()
            for verifier in verifiers:
                verifier.verify_pool_idle.assert_not_called()


class TestLauncher(unittest.TestCase):
    def test_host_identity_and_cutover_required(self):
        launcher = load_launcher()
        with (patch.object(launcher.os, "uname", return_value=SimpleNamespace(nodename="vpsre-4554655633")),
              patch.object(launcher.os, "getuid", return_value=999),
              patch.object(launcher.os, "geteuid", return_value=999) as uid,
              patch.object(launcher.os, "getgid", return_value=986),
              patch.object(launcher.os, "getegid", return_value=986),
              patch.object(launcher.os, "getgroups", return_value=[986, 987]) as groups,
              patch.object(launcher.subprocess, "check_output", return_value="kvm"),
              patch.object(env, "vps_ide_cutover_confirmed", return_value=True) as gate):
            launcher.check_vps()
            for mock, bad, good in ((uid, 996, 999), (groups, [986, 987, 0], [986, 987]),
                                    (gate, False, True)):
                mock.return_value = bad
                with self.assertRaises(RuntimeError):
                    launcher.check_vps()
                mock.return_value = good


    def test_app_restricts_routes_and_uses_vps_pool(self):
        import sys
        from types import ModuleType
        from uuid import uuid4
        from sandbox.ide_fixture_gate import fixture_digest

        launcher = load_launcher()
        payload = {"run_id": str(uuid4()), "mode": "RUN_CODE",
                   "language": "python", "source_code": "synthetic", "input": ""}
        manifest = __import__("json").dumps([fixture_digest(payload)])
        args = SimpleNamespace(approved_digests="/manifest", key_file="/key",
                               schema="/schema", ledger="/ledger")
        runner, policy = Mock(), Mock()
        runner.startup_readiness.return_value = {0: "READY", 1: "HELD"}
        allowed = ["/health/live", "/health/ready", "/internal/v1/runs",
                   "/internal/v1/runs/{run_id}", "/internal/v1/runs/{run_id}/fence"]
        app = SimpleNamespace(router=SimpleNamespace(routes=[
            SimpleNamespace(path=path) for path in
            allowed + ["/internal/v1/judge", "/internal/v1/static", "/docs"]]))
        contract = ModuleType("api.contract")
        contract.RC1Contract = Mock()
        http = ModuleType("api.native_http")
        http.create_native_app = Mock(return_value=app)
        with (patch.dict(sys.modules, {"api.contract": contract, "api.native_http": http}),
              patch.object(launcher, "trusted_read", side_effect=[manifest, "synthetic-key", "{}"]),
              patch.object(launcher.subprocess, "check_output", return_value="synthetic-version"),
              patch.object(native_box_pool, "make_vps_ide_pool_runner", return_value=(runner, policy)),
              patch.object(native_box_pool, "make_vm_ide_pool_runner") as vm):
            result = launcher.build_app(args)
        self.assertIs(result, app)
        self.assertEqual([r.path for r in app.router.routes], allowed)
        call = http.create_native_app.call_args.kwargs
        self.assertEqual(call["run_ledger_directory"], "/ledger")
        self.assertIs(call["runner"], runner)
        self.assertTrue(call["enable_runs"])
        self.assertTrue(call["ide_admission"](payload))
        self.assertFalse(call["ide_admission"]({**payload, "run_id": str(uuid4())}))
        vm.assert_not_called()

    def test_unheld_not_ready_blocks_http_start(self):
        import sys
        from types import ModuleType
        launcher = load_launcher()
        args = SimpleNamespace(approved_digests="/manifest", key_file="/key",
                               schema="/schema", ledger="/ledger")
        runner = Mock()
        runner.startup_readiness.return_value = {0: "READY", 1: "NOT_READY"}
        contract = ModuleType("api.contract")
        contract.RC1Contract = Mock()
        http = ModuleType("api.native_http")
        http.create_native_app = Mock()
        with (patch.dict(sys.modules, {"api.contract": contract, "api.native_http": http}),
              patch.object(launcher, "trusted_read", side_effect=['["' + 'a' * 64 + '"]', "synthetic-key", "{}"]),
              patch.object(launcher.subprocess, "check_output", return_value="synthetic-version"),
              patch.object(native_box_pool, "make_vps_ide_pool_runner", return_value=(runner, Mock()))):
            with self.assertRaisesRegex(RuntimeError, "Unheld slot"):
                launcher.build_app(args)


if __name__ == "__main__":
    unittest.main()
