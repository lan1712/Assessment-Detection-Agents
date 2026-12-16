"""Native Judge launcher for authorized synthetic VM smoke tests."""

import subprocess
import sys
from pathlib import Path


APP_ROOT = "/opt/judge-native-mvp"
SCHEMA_PATH = "/etc/judge-native/rc1.json"
KEY_PATH = "/etc/judge-native/test-api-key"

HOST = "127.0.0.1"
PORT = 18080
INODE_LIMIT = 128


def version(argv):
    return subprocess.check_output(
        argv,
        text=True,
        timeout=5,
    ).strip().splitlines()[0]


def main():
    sys.path.insert(0, APP_ROOT)

    import uvicorn

    from api.contract import RC1Contract
    from api.native_http import create_native_app
    from execution.test_runner import TestRunner
    from sandbox.environment_verifier import EnvironmentVerifier
    from sandbox.lifecycle_guard import LifecycleGuard
    from sandbox.native_runtime_factory import NativeRuntimeFactory

    verifier = EnvironmentVerifier()

    if verifier.verify_idle() is not True:
        raise RuntimeError("Native runtime preflight failed")

    api_key = Path(KEY_PATH).read_text().strip()

    if not api_key:
        raise RuntimeError("Internal API key is missing")

    factory = NativeRuntimeFactory(
        guard_factory=lambda: LifecycleGuard(
            lock_path="/var/lib/judge-runtime/lifecycle.lock",
            state_directory="/var/lib/judge-runtime/state",
        ),
        verifier_factory=EnvironmentVerifier,
        inode_limit=INODE_LIMIT,
    )

    runner = TestRunner(
        backend_factory=factory,
        judge_version="native-mvp-smoke",
        compiler_versions={
            "cpp": version(["/usr/bin/g++", "--version"]),
            "python": version(["/usr/bin/python3", "--version"]),
        },
        isolate_version="2.7",
    )

    app = create_native_app(
        contract=RC1Contract(SCHEMA_PATH),
        api_key=api_key,
        runner=runner,
        readiness_check=verifier.verify_idle,
    )

    uvicorn.run(
        app,
        host=HOST,
        port=PORT,
        workers=1,
        access_log=False,
        log_level="warning",
    )


if __name__ == "__main__":
    main()
