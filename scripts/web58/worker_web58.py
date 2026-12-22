from pathlib import Path
import subprocess as sp, time, os, socket, secrets, uuid, sys, tempfile, json

from types import SimpleNamespace
local=Path(__file__).resolve().parent
root=local.parent.parent
be=root/'apps/backend'
kit=root/'contracts/ai-harness'
assert not os.environ.get('GEMINI_API_KEY') and not os.environ.get('GEMINI_VERIFY_TOKEN')
args=SimpleNamespace(mysql_image='mysql@sha256:32e5836cf9530d670b55a27114f647c7d6bca27efacb87b47f83b41e7362c378',case='ok',
 judge_python=os.getenv('WEB58_JUDGE_PYTHON'),
 judge_schema=Path(os.getenv('WEB58_JUDGE_SCHEMA','')))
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
mp = 3308
ap = int(os.environ["PORT53"])
secret = secrets.token_hex(24)
live=os.environ['DEMO58_MODE']=='GEMINI'
if os.environ['DEMO58_MODE'] not in ('OFFLINE','GEMINI'):raise ValueError("MODE")
env.update(
    DEMO58_LANGUAGE=os.environ["DEMO58_LANGUAGE"],
    PYTHONUTF8="1",
    DEMO58_MODE=os.environ["DEMO58_MODE"],
    DEMO58_COMMIT=os.environ["DEMO58_COMMIT"],
    WORKER_TEST_CASE=args.case,
    APP_PROFILE="synthetic",
    WORKER_MODE="SANDBOX" if live else "MOCK",
    DEPLOYMENT_EPOCH=os.environ["AI_HARNESS_LOCAL_EPOCH"],
    WORKER_REDIS_URL="redis://127.0.0.1:" + str(rp),
    DATABASE_URL=f"mysql://root:{secret}@127.0.0.1:{mp}/w23_auth_poc",
    WORKER_PROMPT_V3=str(kit / "prompts/v3.effective.md"),

    WORKER_AI_PROVIDER="GEMINI", AI_HARNESS_URL=url(ap),
    AI_HARNESS_LOCAL_KEY=os.environ["AI_HARNESS_LOCAL_KEY"],
    SIMILARITY_MOCK_URL=url(sp1),
)


docker_env={k:v for k,v in env.items() if k.upper() in ("PATH","SYSTEMROOT","USERPROFILE","TEMP","TMP","APPDATA","LOCALAPPDATA","HOME","COMSPEC","WINDIR")}
if live:
    env.update(JUDGE_URL=os.environ["JUDGE_URL"],JUDGE_API_KEY=os.environ["JUDGE_API_KEY"])
else:
    env.update(JUDGE_MOCK_URL=url(jp),JUDGE_MOCK_KEY=secrets.token_hex(24))

def docker(*args, **kw):
    kw.setdefault("env",docker_env)
    kw.setdefault("stdout",sp.DEVNULL)
    return sp.run(["docker", *args], check=True, **kw)


kids = []


def start(cmd, cwd, env, **kwargs):
    p = sp.Popen(cmd, cwd=cwd, env=env, **kwargs)
    kids.append(p)
    return p


done = local / (name + ".stop")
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
        env={**docker_env, "MYSQL_ROOT_PASSWORD": secret, "MYSQL_DATABASE": "w23_auth_poc"},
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
    if not live:
        code = """import os,uvicorn,threading,time,pathlib
from api.contract import RC1Contract
from api.http_app import create_app
a=create_app(contract=RC1Contract(os.environ['JSCHEMA']),api_key=os.environ['JUDGE_MOCK_KEY'],mock_verdict='AC')
s=uvicorn.Server(uvicorn.Config(a,host='127.0.0.1',port=int(os.environ['JPORT']),access_log=False,log_level='error'))
th=threading.Thread(target=s.run,daemon=True)
th.start()
end=time.time()+2500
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
            JSCHEMA=linux(args.judge_schema),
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
    services = {k: v for k,v in env.items() if k.upper() in ("PATH","SYSTEMROOT","USERPROFILE","TEMP","TMP")}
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
    for _ in range(120):
        try:
            docker(*dbcmd, input=b"SELECT 1;", stderr=sp.DEVNULL)
            break
        except sp.CalledProcessError:
            time.sleep(0.5)
    else:
        raise RuntimeError("MySQL not ready")
    docker(*dbcmd, input=(be / "prisma/schema_bootstrap_REVIEW.sql").read_bytes())
    for p in ((ap, sp1) if live else (jp, ap, sp1)):
        with socket.create_connection(("127.0.0.1", p), timeout=3):
            pass

    epoch=env["DEPLOYMENT_EPOCH"]
    end=local/(epoch+".end")
    report=local/"web58-progress.txt"
    auth=secrets.token_hex(32)
    docker("run","--pull=never","--rm","-d","--name",name+"-auth","-p","127.0.0.1:6380:6379","-e","RP","redis:7.4-alpine","sh","-c",'exec redis-server --requirepass "$RP"',env={**docker_env,"RP":auth})
    containers.append(name+"-auth")
    seed='''const db=new (require('@prisma/client').PrismaClient)()
    const hash=require('bcryptjs').hashSync(process.env.WEB58_PASSWORD,12)
    db.users.createMany({data:['lecturer','s1','s2','s3'].map((id,i)=>({
      id:require('crypto').randomUUID(),username:'demo_'+id,display_name:'Demo '+id,
      student_code:i?id:null,role:i?'STUDENT':'LECTURER',is_active:true,created_at:new Date(),password_hash:hash
    }))}).then(()=>db.$disconnect()).catch(()=>process.exit(1))'''
    api_password=os.environ["WEB58_PASSWORD"]
    sp.run(['node','-e',seed],cwd=be,env=dict(services,DATABASE_URL=env['DATABASE_URL'],WEB58_PASSWORD=os.environ.pop("WEB58_PASSWORD")),check=True)
    api=dict(services,APP_PROFILE="synthetic",DATABASE_URL=env["DATABASE_URL"],REDIS_URL=f"redis://:{auth}@127.0.0.1:6380/0",JWT_SECRET=secrets.token_hex(32),JWT_ISSUER="demo",JWT_AUDIENCE="demo",JOIN_CODE_SECRET=secrets.token_hex(32),AUTH_TRUSTED_ORIGINS="http://127.0.0.1:5191",PORT="3000",DEPLOYMENT_EPOCH=epoch,SUBMISSION_CAPACITY="3")
    start(["node","--import","tsx","src/entrypoints/api.ts"],be,api)
    start(["node","node_modules/vite/bin/vite.js","preview","apps/web","--port","5191","--host","127.0.0.1","--strictPort"],root,dict(services,VITE_AUTH_MODE="api",VITE_API_BASE_URL="/"))
    start(["node","--import","tsx","src/entrypoints/worker.ts"],be,env)
    for p in [3000,5191]:
        for _ in range(60):
            try:
                with socket.create_connection(("127.0.0.1",p),timeout=1):break
            except OSError: time.sleep(.25)
        else:raise RuntimeError("web startup failed")
    import urllib.request
    http=urllib.request.build_opener(urllib.request.ProxyHandler({}))
    assert http.open("http://127.0.0.1:5191/login",timeout=6).status==200
    if not live:
        payload=json.dumps(dict(username='demo_lecturer',password=api_password)).encode()
        req=urllib.request.Request("http://127.0.0.1:5191/api/v1/auth/login",data=payload,headers={'Content-Type':'application/json','Origin':'http://127.0.0.1:5191'})
        assert http.open(req,timeout=6).status==200
    from sample_check58 import session_sql
    import hashlib
    languages={'both':('cpp','python'),'cpp':('cpp',),'python':('python',)}[env['DEMO58_LANGUAGE']]
    hashes=json.loads(os.environ['DEMO58_HASHES'])
    samples={}
    for lang in languages:
        raw_sample=(local / f"sample58-{lang}.json").read_bytes()
        if hashlib.sha256(raw_sample).hexdigest()!=hashes[lang]:
            raise RuntimeError("Sample changed")
        samples[lang]=json.loads(raw_sample)
    checks=session_sql(samples).encode('ascii')
    previous=None
    def snapshot():
        global previous
        sql=b'''select count(*) as submissions from submissions;
        select stage,state,attempts_used,last_error_code,count(*) as jobs from jobs group by stage,state,attempts_used,last_error_code;
        select judge_version,verdict,count(*) as results from sandbox_results group by judge_version,verdict;
        select parse_status,count(*) as static_results from code_metrics group by parse_status;
        select risk_level,count(*) as samples from similarity_results group by risk_level;
        select publication_status,count(*) as graded from evaluations group by publication_status;
        select count(*) as viva from viva_questions;
        select decision,count(*) as reviewed from review_events group by decision;'''
        result=docker(*dbcmd,input=checks+b"\n"+sql,stdout=sp.PIPE,timeout=10).stdout.decode()
        rows=result.splitlines()
        if rows and rows[0].startswith("sample_language"):
            fields=rows[0].split()
            values=[row.split() for row in rows[1:1+len(languages)] if row and row.split()[0] in languages]
            if values!=previous:
                previous=values
                for row in values:
                    print("WEB58 | Latest assignment | "+" | ".join(f"{k}={v}" for k,v in zip(fields,row)),flush=True)
        summary=env['DEMO58_COMMIT']+" "+env['DEMO58_MODE']+" "+env['DEMO58_LANGUAGE']+" | Similarity MOCK"+chr(10)+result
        report.write_text(summary,encoding='utf8')
        (local/("web58-"+env['DEMO58_MODE']+"-"+env['DEMO58_LANGUAGE']+"-"+epoch+".txt")).write_text(summary,encoding="utf8")
    until=time.monotonic()+2400
    announced=False
    while time.monotonic()<until:
        if any(k.poll() is not None for k in kids):raise RuntimeError('A demo service stopped')
        snapshot()
        if not announced:
            (local/'web58-state.txt').write_text(epoch+' READY')
            announced=True
        for _ in range(10):
            if end.exists():break
            time.sleep(.5)
        if end.exists():break
    snapshot()
    end.unlink(missing_ok=True)
finally:
    done.touch()
    for p in kids:
        if live or p is not kids[0]:
            p.terminate()
        try:
            p.wait(6)
        except sp.TimeoutExpired:
            p.kill()
    for c in containers:
        docker("stop", "-t", "3", c)
    done.unlink(missing_ok=True)
