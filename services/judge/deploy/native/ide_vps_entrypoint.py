"""Review-only, private synthetic VPS IDE launcher. No host execution fallback."""
import argparse
import json
import os
import subprocess
from time import time

from ide_vm_entrypoint import trusted_read


def check_vps():
    from sandbox.environment_verifier import vps_ide_cutover_confirmed
    if (os.uname().nodename != "vpsre-4554655633"
            or os.getuid() != 999 or os.geteuid() != 999
            or os.getgid() != 986 or os.getegid() != 986
            or set(os.getgroups()) != {986, 987}
            or subprocess.check_output(
                ["/usr/bin/systemd-detect-virt"], text=True, timeout=5
            ).strip() != "kvm"
            or vps_ide_cutover_confirmed() is not True):
        raise RuntimeError("VPS IDE cutover prerequisites not confirmed")


def build_app(args):
    from api.contract import RC1Contract
    from api.native_http import create_native_app
    from sandbox.ide_fixture_gate import FixtureGate
    from sandbox.native_box_pool import make_vps_ide_pool_runner

    gate = FixtureGate(json.loads(trusted_read(args.approved_digests)))
    key = trusted_read(args.key_file, secret=True).strip()
    if not key:
        raise ValueError("Missing private IDE key")
    trusted_read(args.schema)

    def version(binary):
        return subprocess.check_output([binary, "--version"], text=True,
                                       timeout=5).splitlines()[0]

    runner, policy = make_vps_ide_pool_runner(
        judge_version="native-ide-vps-staging",
        compiler_versions={"cpp": version("/usr/bin/g++"),
                           "python": version("/usr/bin/python3")},
        isolate_version="2.7",
    )
    app = create_native_app(
        contract=RC1Contract(args.schema), api_key=key,
        runner=runner, readiness_check=policy, enable_runs=True,
        run_ledger_directory=args.ledger, ide_admission=gate,
    )
    states = runner.startup_readiness()
    for box, state in states.items():
        print(f"IDE_BOX_{box}_STARTUP={state}", flush=True)
    if "NOT_READY" in states.values():
        raise RuntimeError("Unheld slot is not physically ready")
    allowed = {"/health/live", "/health/ready", "/internal/v1/runs",
               "/internal/v1/runs/{run_id}", "/internal/v1/runs/{run_id}/fence"}
    app.router.routes[:] = [route for route in app.router.routes if route.path in allowed]
    return app


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--ledger", required=True)
    cmd = parser.add_subparsers(dest="action", required=True)
    serve = cmd.add_parser("serve")
    for flag in ("schema", "key-file", "approved-digests"):
        serve.add_argument("--" + flag, required=True)
    recovery = cmd.add_parser("recover")
    recovery.add_argument("--run-id", required=True)
    recovery.add_argument("--mode", required=True, choices=("RUN_CODE", "RUN_TEST"))
    recovery.add_argument("--box-id", required=True, type=int, choices=(0, 1))
    recovery.add_argument("--clear-stale-markers", action="store_true")
    args = parser.parse_args()
    check_vps()
    if args.action == "serve":
        import uvicorn
        uvicorn.run(build_app(args), host="127.0.0.1", port=18084, workers=1,
                    lifespan="on", access_log=False, log_level="warning")
    else:
        from execution.ide_run_ledger import IdeRunLedger
        from sandbox.environment_verifier import VpsIdeEnvironmentVerifier
        from sandbox.ide_recovery import reconcile_clean_run, reconcile_stale_run
        ledger = IdeRunLedger(args.ledger, clock=time)
        recover = reconcile_stale_run if args.clear_stale_markers else reconcile_clean_run
        result = recover(ledger, run_id=args.run_id, mode=args.mode, box_id=args.box_id,
                         verifier=VpsIdeEnvironmentVerifier(box_id=args.box_id))
        print(json.dumps(result, separators=(",", ":")), flush=True)


if __name__ == "__main__":
    main()
