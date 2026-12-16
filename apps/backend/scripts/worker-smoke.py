from pathlib import Path
import subprocess as sp, time, os, socket, secrets, uuid, sys, tempfile, json

# Local synthetic smoke. Start only the repository's mock servers and disposable containers.
import argparse

cli = argparse.ArgumentParser()
cli.add_argument("--toolkit", type=Path, required=True)
cli.add_argument(
    "--judge-schema",
    required=True,
    help="Linux path to the private Judge RC1 OpenAPI file",
)
cli.add_argument(
    "--judge-python",
    required=True,
    help="Absolute Linux Python path with Judge HTTP dev requirements",
)
cli.add_argument("--case", choices=["ok", "drop_member"], default="ok")
cli.add_argument("--mysql-image", default="mysql:8.4")
args = cli.parse_args()
root = Path(__file__).resolve().parents[3]
be = root / "apps/backend"
kit = args.toolkit.resolve(strict=True)
assert (kit / "prompts/v3.effective.md").is_file()
if sys.platform == "win32":

    def linux(p):
        return sp.check_output(
            ["wsl.exe", "-d", "Ubuntu", "--", "wslpath", "-a", p.as_posix()], text=True
        ).strip()
else:

    def linux(p):
        return str(p)


name = "worker_test_" + secrets.token_hex(6)
env = {
    k: v
    for k, v in os.environ.items()
    if k.upper()
    in (
        "PATH",
        "SYSTEMROOT",
        "TMP",
        "TEMP",
        "USERPROFILE",
        "LOCALAPPDATA",
        "APPDATA",
        "COMSPEC",
        "PATHEXT",
        "WINDIR",
        "HOME",
    )
}


def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def url(n):
    return "http://127.0.0.1:" + str(n)


mp, rp, jp, ap, sp1 = [port() for _ in range(5)]
secret = secrets.token_hex(24)
env.update(
    WORKER_TEST_CASE=args.case,
    APP_PROFILE="synthetic",
    WORKER_MODE="MOCK",
    DEPLOYMENT_EPOCH=str(uuid.uuid4()),
    WORKER_REDIS_URL="redis://127.0.0.1:" + str(rp),
    DATABASE_URL=f"mysql://root:{secret}@127.0.0.1:{mp}/{name}",
    WORKER_PROMPT_V3=str(kit / "prompts/v3.effective.md"),
    JUDGE_MOCK_URL=url(jp),
    JUDGE_MOCK_KEY=secrets.token_hex(24),
    AI_MOCK_URL=url(ap),
    AI_HARNESS_LOCAL_KEY=secrets.token_hex(24),
    SIMILARITY_MOCK_URL=url(sp1),
)


def docker(*args, **kw):
    return sp.run(["docker", *args], stdout=sp.DEVNULL, check=True, **kw)


kids = []


def start(cmd, cwd, env, **kwargs):
    p = sp.Popen(cmd, cwd=cwd, env=env, **kwargs)
    kids.append(p)
    return p


tmp = tempfile.TemporaryDirectory()
folder = Path(tmp.name)
done = root.parent / (name + ".stop")
containers = []
try:
    docker(
        "run",
        "--pull=never",
        "--rm",
        "-d",
        "--name",
        name,
        "-p",
        f"127.0.0.1:{mp}:3306",
        "--tmpfs",
        "/var/lib/mysql",
        "-e",
        "MYSQL_ROOT_PASSWORD",
        "-e",
        "MYSQL_DATABASE",
        args.mysql_image,
        env={**os.environ, "MYSQL_ROOT_PASSWORD": secret, "MYSQL_DATABASE": name},
    )
    containers.append(name)
    docker(
        "run",
        "--pull=never",
        "--rm",
        "-d",
        "--name",
        name + "-redis",
        "-p",
        f"127.0.0.1:{rp}:6379",
        "redis:7.4-alpine",
        "redis-server",
        "--save",
        "",
        "--appendonly",
        "no",
    )
    containers.append(name + "-redis")
    code = """import os,uvicorn,threading,time,pathlib
from api.contract import RC1Contract
from api.http_app import create_app
a=create_app(contract=RC1Contract(os.environ['JSCHEMA']),api_key=os.environ['JUDGE_MOCK_KEY'],mock_verdict='AC')
s=uvicorn.Server(uvicorn.Config(a,host='127.0.0.1',port=int(os.environ['JPORT']),access_log=False,log_level='error'))
th=threading.Thread(target=s.run,daemon=True)
th.start()
end=time.time()+150
while th.is_alive() and time.time()<end and not pathlib.Path(os.environ['DONE']).exists():time.sleep(.3)
s.should_exit=True
th.join(3)
"""
    src = linux(root / "services/judge/src")
    opts = {
        k: env[k]
        for k in env
        if k
        in (
            "PATH",
            "SystemRoot",
            "SYSTEMROOT",
            "HOME",
            "USERPROFILE",
            "TEMP",
            "TMP",
            "JUDGE_MOCK_KEY",
        )
    }
    opts.update(
        JPORT=str(jp),
        DONE=linux(done),
        JSCHEMA=args.judge_schema,
        WSLENV="JUDGE_MOCK_KEY:JPORT:DONE:JSCHEMA",
    )
    start_cmd = (
        ["wsl.exe", "-d", "Ubuntu", "--cd", src, "--exec"]
        if sys.platform == "win32"
        else []
    )
    judge = start(
        [*start_cmd, args.judge_python, "-B", "-"],
        root / "services/judge/src",
        opts,
        stdin=sp.PIPE,
    )
    judge.stdin.write(code.encode())
    judge.stdin.close()
    ai = root / "services/ai-harness"
    replies = json.loads((ai / "tests/fixtures/scoring/scripts.json").read_text())[
        "OFFICIAL"
    ]
    viva = json.loads(
        (ai / "tests/fixtures/viva/high_risk_sum.json")
        .read_text()
        .replace("line 2", "line 12")
    )["questions"]
    for row in viva:
        row["evidence_lines"] = [{"from_line": 12, "to_line": 12}]
    replies.append({"status": "OK", "candidate": viva})
    (folder / "mock.json").write_text(json.dumps({"OFFICIAL": replies}))
    services = {
        k: env[k]
        for k in env
        if k in ("PATH", "SYSTEMROOT", "HOME", "USERPROFILE", "TEMP", "TMP")
    }
    start(
        [
            sys.executable,
            "-B",
            "-m",
            "uvicorn",
            "src.main:create_app",
            "--factory",
            "--host",
            "127.0.0.1",
            "--port",
            str(ap),
            "--no-access-log",
            "--log-level",
            "error",
        ],
        ai,
        {
            **services,
            "AI_HARNESS_LOCAL_KEY": env["AI_HARNESS_LOCAL_KEY"],
            "TV3_SCHEMA_DIR": str(kit / "schemas"),
            "AI_HARNESS_MODE": "MOCK",
            "AI_HARNESS_LOCAL_EPOCH": env["DEPLOYMENT_EPOCH"],
            "AI_HARNESS_MOCK_SCRIPT": str(folder / "mock.json"),
        },
    )
    start(
        [
            "node",
            "mock-similarity/mock-similarity-server.mjs",
            "--port",
            str(sp1),
            "--scenario",
            "mixed",
            "--polls",
            "1",
            "--get-mode",
            args.case,
        ],
        be,
        services,
    )
    dbcmd = [
        "exec",
        "-i",
        name,
        "sh",
        "-c",
        'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql --protocol=tcp -h127.0.0.1 -uroot "$MYSQL_DATABASE"',
    ]
    for _ in range(60):
        try:
            docker(*dbcmd, input=b"SELECT 1;", stderr=sp.DEVNULL)
            break
        except sp.CalledProcessError:
            time.sleep(0.5)
    else:
        raise RuntimeError("MySQL not ready")
    docker(*dbcmd, input=(be / "prisma/schema_bootstrap_REVIEW.sql").read_bytes())
    for p in (jp, ap, sp1):
        with socket.create_connection(("127.0.0.1", p), timeout=3):
            pass
    rc = sp.run(
        ["node", "--import", "tsx", "--test", "tests/contract/worker.mysql.test.ts"],
        cwd=be,
        env=env,
        timeout=115,
    ).returncode
    if rc:
        sp.run(
            ["docker", *dbcmd],
            input=b"select stage,state,attempts_used,last_error_code from jobs; select status,error_code from scan_attempts;",
        )
    sys.exit(rc)
finally:
    done.touch()
    for p in kids:
        if p is not kids[0]:
            p.terminate()
        try:
            p.wait(6)
        except sp.TimeoutExpired:
            p.kill()
    for c in containers:
        docker("stop", "-t", "3", c)
    done.unlink(missing_ok=True)
    tmp.cleanup()
