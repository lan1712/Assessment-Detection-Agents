from pathlib import Path
import subprocess as sp
import time
import os
import socket
import secrets
import uuid
import sys
import tempfile
import json
import urllib.request

root = Path(__file__).resolve().parents[3]
be = root / "apps/backend"

judge_url = os.environ.get("JUDGE_URL", "").strip()
judge_api_key = os.environ.get("JUDGE_API_KEY", "").strip()
if not judge_url or not judge_api_key:
    print("ERROR: JUDGE_URL and JUDGE_API_KEY must be set in environment", file=sys.stderr)
    sys.exit(2)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def url(port_num: int) -> str:
    return f"http://127.0.0.1:{port_num}"


# 1. Verify authenticated readiness of Native Judge and fetch live deployment_epoch
req = urllib.request.Request(
    judge_url.rstrip("/") + "/health/ready",
    headers={"X-Internal-API-Key": judge_api_key},
    method="GET",
)
try:
    with urllib.request.urlopen(req, timeout=10) as resp:
        ready_status = resp.status
        ready_body = json.loads(resp.read().decode("utf-8"))
except Exception as exc:
    print(f"ERROR: Native Judge /health/ready check failed: {exc}", file=sys.stderr)
    sys.exit(2)

if ready_status != 200 or ready_body.get("status") != "ready":
    print(f"ERROR: Native Judge not ready: status={ready_status} body={ready_body}", file=sys.stderr)
    sys.exit(2)

epoch = ready_body.get("deployment_epoch") or str(uuid.uuid4())
print(f"[PRECHECK] Native Judge /health/ready HTTP {ready_status} | status={ready_body.get('status')} | deployment_epoch={epoch}")

# 2. Prepare disposable database in WSL MySQL + dynamic port (>10000) TCP forwarders
db_name = "worker_sandbox_" + secrets.token_hex(6)
db_user = "codentity_e2e"
db_pass = secrets.token_hex(16)
mp, rp, ap, sp1 = [free_port() for _ in range(4)]


def wsl_mysql(sql: str) -> str:
    res = sp.run(
        ["wsl.exe", "-d", "Ubuntu-26.04", "-u", "root", "--", "mysql", "-N", "-B"],
        input=sql.encode("utf-8"),
        stdout=sp.PIPE,
        stderr=sp.PIPE,
        check=True,
    )
    return res.stdout.decode("utf-8", errors="replace")


sp.run(
    [
        "wsl.exe",
        "-d",
        "Ubuntu-26.04",
        "-u",
        "root",
        "--",
        "bash",
        "-lc",
        "service mysql start >/dev/null 2>&1 || true; service redis-server start >/dev/null 2>&1 || true",
    ],
    check=True,
)

wsl_mysql(
    f"DROP DATABASE IF EXISTS `{db_name}`;"
    f"CREATE DATABASE `{db_name}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
    f"CREATE USER IF NOT EXISTS '{db_user}'@'127.0.0.1' IDENTIFIED BY '{db_pass}';"
    f"CREATE USER IF NOT EXISTS '{db_user}'@'localhost' IDENTIFIED BY '{db_pass}';"
    f"CREATE USER IF NOT EXISTS '{db_user}'@'%' IDENTIFIED BY '{db_pass}';"
    f"ALTER USER '{db_user}'@'127.0.0.1' IDENTIFIED BY '{db_pass}';"
    f"ALTER USER '{db_user}'@'localhost' IDENTIFIED BY '{db_pass}';"
    f"ALTER USER '{db_user}'@'%' IDENTIFIED BY '{db_pass}';"
    f"GRANT ALL PRIVILEGES ON `{db_name}`.* TO '{db_user}'@'127.0.0.1';"
    f"GRANT ALL PRIVILEGES ON `{db_name}`.* TO '{db_user}'@'localhost';"
    f"GRANT ALL PRIVILEGES ON `{db_name}`.* TO '{db_user}'@'%';"
    f"FLUSH PRIVILEGES;"
)

schema_sql = (be / "prisma/schema_bootstrap_REVIEW.sql").read_text(encoding="utf-8")
wsl_mysql(f"USE `{db_name}`;\n{schema_sql}")

kids = []


def start(cmd, cwd, child_env, **kwargs):
    p = sp.Popen(cmd, cwd=cwd, env=child_env, **kwargs)
    kids.append(p)
    return p


tmp = tempfile.TemporaryDirectory()
folder = Path(tmp.name)

# 3. Built-in TCP proxy for MySQL (>10000 -> 3306) and Redis (>10000 -> 6379) + RC2-compliant Mock AI Harness
proxy_and_ai_script = folder / "mock_ai_and_proxy.py"
proxy_and_ai_script.write_text(
    '''import sys, json, hashlib, socket, threading, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

mp, rp, ap = int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3])
epoch = sys.argv[4]
ai_key = sys.argv[5]
service_instance_id = str(uuid.uuid4())

def bridge(src, dst):
    try:
        while True:
            data = src.recv(65536)
            if not data:
                break
            dst.sendall(data)
    except Exception:
        pass
    finally:
        try:
            src.close()
        except Exception:
            pass
        try:
            dst.close()
        except Exception:
            pass

def run_proxy(listen_port, target_port):
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("127.0.0.1", listen_port))
    srv.listen(128)
    while True:
        client, _ = srv.accept()
        client.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        upstream = socket.create_connection(("127.0.0.1", target_port), timeout=5)
        upstream.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        threading.Thread(target=bridge, args=(client, upstream), daemon=True).start()
        threading.Thread(target=bridge, args=(upstream, client), daemon=True).start()

threading.Thread(target=run_proxy, args=(mp, 3306), daemon=True).start()
threading.Thread(target=run_proxy, args=(rp, 6379), daemon=True).start()

def canonical_sha256(val):
    raw = json.dumps(val, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()

class AIHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        return

    def _send(self, code, payload, req_id=None):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        if req_id:
            self.send_header("X-Request-ID", req_id)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        req_id = self.headers.get("X-Request-ID")
        if self.headers.get("X-Internal-API-Key") != ai_key:
            return self._send(401, {"error": {"code": "UNAUTHENTICATED", "message": "bad key", "retryable": False}}, req_id)
        if self.path == "/health/ready":
            return self._send(200, {
                "status": "ready",
                "deployment_epoch": epoch,
                "service_instance_id": service_instance_id
            }, req_id)
        return self._send(404, {"error": {"code": "NOT_FOUND", "message": "not found", "retryable": False}}, req_id)

    def do_POST(self):
        req_id = self.headers.get("X-Request-ID")
        if self.headers.get("X-Internal-API-Key") != ai_key:
            return self._send(401, {"error": {"code": "UNAUTHENTICATED", "message": "bad key", "retryable": False}}, req_id)
        length = int(self.headers.get("Content-Length", "0"))
        req = json.loads(self.rfile.read(length).decode("utf-8"))
        req_id = req_id or req.get("request_id")
        snap = req["snapshot"]
        sim = snap["similarity_evidence"]
        high = sim.get("risk_level") == "high"
        matched = sim.get("matched_lines") or []
        viva = []
        if high:
            span = matched[0] if matched else {"from_line": 1, "to_line": 1}
            viva = [
                {
                    "question": "Explain how your solution reads input and computes the sum.",
                    "expected_answer": "Reads two integers from standard input and prints their sum.",
                    "question_type": "LOGIC",
                    "evidence_lines": [{"from_line": span["from_line"], "to_line": span["from_line"]}],
                },
                {
                    "question": "What is the time and space complexity of this implementation?",
                    "expected_answer": "O(1) time and O(1) auxiliary space.",
                    "question_type": "COMPLEXITY",
                    "evidence_lines": [{"from_line": span["from_line"], "to_line": span["from_line"]}],
                },
            ]
        corr_score = snap["sandbox_evidence"]["correctness_score"]
        total_score = f"{float(corr_score) + 3.00:.2f}"
        tool_trace = [
            {"tool_name": "get_sandbox_evidence", "status": "SUCCESS", "result_sha256": canonical_sha256(snap["sandbox_evidence"])},
            {"tool_name": "get_static_evidence", "status": "SUCCESS", "result_sha256": canonical_sha256(snap["static_evidence"])},
            {"tool_name": "get_similarity_evidence", "status": "SUCCESS", "result_sha256": canonical_sha256(snap["similarity_evidence"])},
        ]
        return self._send(200, {
            "success": True,
            "data": {
                "schema_version": "1.1",
                "mode": "OFFICIAL",
                "experiment_method": None,
                "binding": req["binding"],
                "reservation_id": req["budget_reservation"]["reservation_id"],
                "validation": {
                    "status": "PASSED",
                    "tool_coverage": 3,
                    "tool_trace": tool_trace,
                    "repair_rounds_used": 0,
                },
                "assessment": {
                    "plagiarism_flag": high,
                    "feedback_for_student": "All sandbox test cases passed with clean structure.",
                    "total_score": total_score,
                    "criterion_scores": [
                        {
                            "criterion_key": "correctness",
                            "score": corr_score,
                            "max_score": "5.00",
                            "scoring_source": "DETERMINISTIC",
                            "reasoning": "Matched all test cases in Native Judge sandbox.",
                            "evidence_refs": [snap["sandbox_evidence"]["sandbox_result_id"]],
                        },
                        {
                            "criterion_key": "style",
                            "score": "3.00",
                            "max_score": "5.00",
                            "scoring_source": "AI",
                            "reasoning": "Clear and concise implementation.",
                            "evidence_refs": [snap["static_evidence"]["code_metrics_id"]],
                        },
                    ],
                    "viva_questions": viva,
                },
                "usage": {
                    "llm_calls": 1,
                    "input_tokens": 500,
                    "output_tokens": 200,
                    "repair_rounds": 0,
                    "cost_micro_usd": None,
                },
            },
        }, req_id)

ThreadingHTTPServer(("127.0.0.1", ap), AIHandler).serve_forever()
''',
    encoding="utf-8",
)

prompt_file = folder / "v3.effective.md"
prompt_file.write_text("# Synthetic V3 Prompt for SANDBOX E2E\n", encoding="utf-8")

base_env = {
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

ai_key = secrets.token_hex(24)
test_env = {
    **base_env,
    "APP_PROFILE": "synthetic",
    "WORKER_MODE": "SANDBOX",
    "DEPLOYMENT_EPOCH": epoch,
    "WORKER_REDIS_URL": f"redis://127.0.0.1:{rp}/0",
    "DATABASE_URL": f"mysql://{db_user}:{db_pass}@127.0.0.1:{mp}/{db_name}",
    "WORKER_PROMPT_V3": str(prompt_file),
    "JUDGE_URL": judge_url,
    "JUDGE_API_KEY": judge_api_key,
    "AI_MOCK_URL": url(ap),
    "AI_HARNESS_LOCAL_KEY": ai_key,
    "SIMILARITY_MOCK_URL": url(sp1),
}

try:
    start(
        [sys.executable, "-B", str(proxy_and_ai_script), str(mp), str(rp), str(ap), epoch, ai_key],
        be,
        base_env,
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
            "ok",
        ],
        be,
        base_env,
    )

    for port_check in (mp, rp, ap, sp1):
        for _ in range(30):
            try:
                with socket.create_connection(("127.0.0.1", port_check), timeout=1):
                    break
            except OSError:
                time.sleep(0.2)
        else:
            raise RuntimeError(f"Service on 127.0.0.1:{port_check} not ready")

    rc = sp.run(
        ["node", "--import", "tsx", "--test", "tests/contract/worker.sandbox.mysql.test.ts"],
        cwd=be,
        env=test_env,
        timeout=150,
    ).returncode

    if rc != 0:
        print("=== FAILURE DB DIAGNOSTICS ===", file=sys.stderr)
        diag = wsl_mysql(
            f"USE `{db_name}`;"
            "SELECT id, stage, state, attempts_used, last_error_code FROM jobs;"
            "SELECT id, language, assessment_blocker_json FROM submissions;"
        )
        print(diag, file=sys.stderr)

    sys.exit(rc)
finally:
    for p in kids:
        try:
            p.terminate()
        except Exception:
            pass
        try:
            p.wait(5)
        except Exception:
            try:
                p.kill()
            except Exception:
                pass
    try:
        wsl_mysql(f"DROP DATABASE IF EXISTS `{db_name}`;")
    except Exception:
        pass
    try:
        sp.run(
            [
                "wsl.exe",
                "-d",
                "Ubuntu-26.04",
                "--",
                "redis-cli",
                "EVAL",
                f"for _,k in ipairs(redis.call('keys','mvp51-{epoch}*')) do redis.call('del',k) end return 1",
                "0",
            ],
            stdout=sp.DEVNULL,
            stderr=sp.DEVNULL,
        )
    except Exception:
        pass
    tmp.cleanup()
