"""Private, synthetic-only two-box VM launcher and offline UNKNOWN recovery.

Not a VPS installer. Use the same ledger directory for every restart;
never recreate it to clear holds. Explicitly approved payloads only.
"""
import argparse
import json
import os
import stat
import subprocess
from pathlib import Path
from time import time


def trusted_read(path, *, secret=False):
    path = Path(path)
    if not path.is_absolute():
        raise ValueError("Absolute config path required")
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    with os.fdopen(fd, "r", encoding="utf-8") as stream:
        info = os.fstat(stream.fileno())
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != 0
                or info.st_mode & 0o022 or info.st_nlink != 1
                or info.st_size > 4 * 1024 * 1024
                or (secret and (info.st_gid != 986 or stat.S_IMODE(info.st_mode) != 0o640))):
            raise ValueError("Untrusted config file")
        return stream.read()


def check_vm():
    if (os.uname().nodename != "judge-mvp" or os.geteuid() != 996
            or subprocess.check_output(
                ["/usr/bin/systemd-detect-virt"], text=True, timeout=5
            ).strip() != "oracle"):
        raise RuntimeError("Only the approved Judge-MVP service account is supported")


def build_app(args):
    from api.contract import RC1Contract
    from api.native_http import create_native_app
    from sandbox.ide_fixture_gate import FixtureGate
    from sandbox.native_box_pool import make_vm_ide_pool_runner

    gate = FixtureGate(json.loads(trusted_read(args.approved_digests)))
    key = trusted_read(args.key_file, secret=True).strip()
    if not key:
        raise ValueError("Missing private IDE key")
    # Schema is separately provisioned; validate its file policy before loading.
    trusted_read(args.schema)
    def version(binary):
        return subprocess.check_output([binary, "--version"], text=True,
                                       timeout=5).splitlines()[0]
    runner, policy = make_vm_ide_pool_runner(
        judge_version="native-ide-recovery-vm",
        compiler_versions={"cpp": version("/usr/bin/g++"), "python": version("/usr/bin/python3")},
        isolate_version="2.7",
    )
    app = create_native_app(contract=RC1Contract(args.schema), api_key=key,
                            runner=runner, readiness_check=policy, enable_runs=True,
                            run_ledger_directory=args.ledger, ide_admission=gate)
    # RunStore now owns the ledger exclusively and has restored durable holds.
    states = runner.startup_readiness()
    for box, state in states.items():
        print(f"IDE_BOX_{box}_STARTUP={state}", flush=True)
    if "NOT_READY" in states.values():
        raise RuntimeError("Unheld slot is not physically ready")
    # Restrict this app to the IDE surface; no grading/static routes.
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
    check_vm()
    if args.action == "serve":
        import uvicorn
        uvicorn.run(build_app(args), host="127.0.0.1", port=18084, workers=1,
                    lifespan="on", access_log=False, log_level="warning")
    else:
        from execution.ide_run_ledger import IdeRunLedger
        from sandbox.environment_verifier import EnvironmentVerifier
        from sandbox.ide_recovery import reconcile_clean_run, reconcile_stale_run
        ledger = IdeRunLedger(args.ledger, clock=time)
        recover = reconcile_stale_run if args.clear_stale_markers else reconcile_clean_run
        result = recover(ledger, run_id=args.run_id, mode=args.mode,
                         box_id=args.box_id, verifier=EnvironmentVerifier(box_id=args.box_id))
        print(json.dumps(result, separators=(",", ":")), flush=True)


if __name__ == "__main__":
    main()
