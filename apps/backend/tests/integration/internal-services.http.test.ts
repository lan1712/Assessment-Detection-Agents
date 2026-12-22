// Smoke tích hợp qua HTTP loopback với server thật (Python): Judge/Static Mock (TV1-04) và AI Harness (TV3).
// Tự khởi động/tắt server, không dùng mạng ngoài, không thêm package. Chạy khi đặt đủ biến môi trường (xem README tích hợp), ngược lại SKIP.
//   RUN_HTTP_INTEGRATION=1  JUDGE_RC1_SCHEMA=<openapi RC1>  STATIC_RC1_FIXTURES=<zip Static>  TV1_HTTP_PYTHON=<python có fastapi/uvicorn>
//   (AI Harness) AI_HARNESS_PYTHON=<python>  TV3_SCHEMA_DIR=<AI_RC2>  [TV3_SNAPSHOT_VECTORS=<RC2_original.json> cho nhánh 200]
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { ServiceError, canonicalJson, sha256Hex } from '../../src/integrations/shared/internal-http.js';
import type { JobRow } from '../../src/integrations/shared/job-dispatch.js';
import { JudgeAdapter, type JudgeInput } from '../../src/integrations/judge/judge-adapter.js';
import { AiHarnessAdapter, type AssessRequest } from '../../src/integrations/ai-harness/ai-harness-adapter.js';

const ROOT = path.resolve(process.cwd(), '../..');
const env = process.env;
const FX = path.join(ROOT, 'services/judge/tests/contract/fixtures/v1.1');
const readFx = (n: string) => JSON.parse(fs.readFileSync(path.join(FX, n), 'utf8').replace(/^\uFEFF/, '')) as Record<string, any>;
const children: ChildProcess[] = [];

async function freePort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const port = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}
async function waitLive(port: number, key: string): Promise<void> {
  const end = Date.now() + 15000;
  for (;;) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health/live`, { headers: { 'X-Internal-API-Key': key } });
      if (r.status === 200) return;
    } catch { /* chưa lắng nghe */ }
    if (Date.now() > end) throw new Error('server không lên trong 15s');
    await new Promise((r) => setTimeout(r, 100));
  }
}
function launch(python: string, args: string[], cwd: string, extraEnv: Record<string, string>): ChildProcess {
  const child = spawn(python, args, { cwd, env: { ...env, PYTHONDONTWRITEBYTECODE: '1', ...extraEnv }, stdio: 'ignore' });
  children.push(child);
  return child;
}
after(() => { for (const c of children) c.kill('SIGKILL'); });

const judgeGate = env.RUN_HTTP_INTEGRATION === '1' && !!env.JUDGE_RC1_SCHEMA && !!env.STATIC_RC1_FIXTURES && !!env.TV1_HTTP_PYTHON;
const aiGate = env.RUN_HTTP_INTEGRATION === '1' && !!env.AI_HARNESS_PYTHON;
const SKIP_J = !judgeGate && 'đặt RUN_HTTP_INTEGRATION=1, JUDGE_RC1_SCHEMA, STATIC_RC1_FIXTURES, TV1_HTTP_PYTHON';
const SKIP_A = !aiGate && 'đặt RUN_HTTP_INTEGRATION=1 và AI_HARNESS_PYTHON';

const jobFrom = (id: Record<string, any>, stage: 'JUDGE' | 'STATIC'): JobRow => ({
  id: id.job_id, job_key: `${stage}:${id.submission_id}:gen1`, stage, submission_id: id.submission_id, scan_batch_id: null,
  state: 'RUNNING', generation: id.generation, fencing_token: BigInt(id.fencing_token), execution_epoch: id.deployment_epoch,
});
const judgeInput = (req: Record<string, any>): JudgeInput => {
  const { schema_version, job_id, generation, fencing_token, submission_id, deployment_epoch, ...rest } = req; // eslint-disable-line @typescript-eslint/no-unused-vars
  return rest as JudgeInput;
};

describe('Judge/Static Mock thật (TV1-04) <-> JudgeAdapter', { skip: SKIP_J }, () => {
  const key = randomUUID().replace(/-/g, '');
  const ports: Record<string, number> = {};
  let zip: Record<string, string> = {};
  const url = (v: string) => `http://127.0.0.1:${ports[v]}`;
  const adapter = (v: string, k = key, timeoutMs = 10000) => new JudgeAdapter({ baseUrl: url(v), apiKey: k, timeoutMs });

  before(async () => {
    const dump = spawnSync(env.TV1_HTTP_PYTHON as string, ['-c',
      'import sys,json,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n:z.read(n).decode("utf-8-sig") for n in z.namelist()}))',
      env.STATIC_RC1_FIXTURES as string], { encoding: 'utf8' });
    assert.equal(dump.status, 0, dump.stderr);
    zip = JSON.parse(dump.stdout);
    const code = 'import os,uvicorn\nfrom api.contract import RC1Contract\nfrom api.http_app import create_app\n'
      + 'app=create_app(contract=RC1Contract(os.environ["JUDGE_RC1_SCHEMA"]),api_key=os.environ["LOCAL_MOCK_KEY"],mock_verdict=os.environ["MOCK_VERDICT"])\n'
      + 'uvicorn.run(app,host="127.0.0.1",port=int(os.environ["MOCK_PORT"]),access_log=False,log_level="error")\n';
    for (const verdict of ['AC', 'WA', 'CE']) {
      ports[verdict] = await freePort();
      launch(env.TV1_HTTP_PYTHON as string, ['-c', code], ROOT, {
        PYTHONPATH: path.join(ROOT, 'services/judge/src'), JUDGE_RC1_SCHEMA: env.JUDGE_RC1_SCHEMA as string,
        LOCAL_MOCK_KEY: key, MOCK_VERDICT: verdict, MOCK_PORT: String(ports[verdict]),
      });
    }
    await Promise.all(Object.values(ports).map((p) => waitLive(p, key)));
  });

  test('health: live 200 và ready 200 (readiness của Mock local, KHÔNG phải Native Judge)', async () => {
    assert.equal(await adapter('AC').live(), 200);
    assert.equal((await adapter('AC').ready()).status, 200);
  });

  for (const [file, verdict] of [['judge_request.json', 'AC'], ['judge_request_multi.json', 'AC'], ['judge_request_python.json', 'AC'], ['judge_request.json', 'WA'], ['judge_request.json', 'CE']] as const) {
    test(`Judge ${file} -> ${verdict}: request dựng từ Job DTO, identity + thứ tự test được kiểm`, async () => {
      const req = readFx(file);
      const out = await adapter(verdict).judge(jobFrom(req, 'JUDGE'), judgeInput(req));
      assert.equal(out.data.overall_verdict, verdict);
      assert.equal(out.data.job_id, req.job_id);
      assert.equal((out.data.test_results as unknown[]).length, req.test_cases.length);
    });
  }

  for (const [src, resp, lang] of [['sample.cpp', 'static_response_cpp.json', 'cpp'], ['invalid.cpp', 'static_response_cpp_partial.json', 'cpp'],
    ['sample.py', 'static_response_python.json', 'python'], ['invalid.py', 'static_response_python_partial.json', 'python']] as const) {
    test(`Static ${src}: parse_status và metrics khớp fixture RC1 (${resp})`, async () => {
      const expected = JSON.parse(zip[resp] as string).data;
      const id = ['job_id', 'generation', 'fencing_token', 'submission_id', 'source_sha256', 'deployment_epoch'].reduce<Record<string, unknown>>((a, k) => ({ ...a, [k]: expected[k] }), {});
      const source = zip[src] as string;
      assert.equal(sha256Hex(source), expected.source_sha256);
      const out = await adapter('AC').static(jobFrom(id, 'STATIC'), { source_sha256: expected.source_sha256, language: lang, source_code: source });
      assert.equal(out.data.parse_status, expected.parse_status);
      assert.deepEqual(out.data.metrics, expected.metrics);
      assert.deepEqual(out.data.diagnostics, expected.diagnostics);
    });
  }

  test('lỗi thật của server: sai key -> 401; sai hash -> 422; body quá lớn -> 413; đều không retryable', async () => {
    const req = readFx('judge_request.json');
    const job = jobFrom(req, 'JUDGE');
    await assert.rejects(adapter('AC', 'sai-key').judge(job, judgeInput(req)), (e) => e instanceof ServiceError && e.status === 401 && e.retryable === false);
    await assert.rejects(adapter('AC').judge(job, { ...judgeInput(req), source_sha256: 'b'.repeat(64) }),
      (e) => e instanceof ServiceError && e.status === 422 && e.code === 'INVALID_REQUEST' && e.retryable === false);
    await assert.rejects(adapter('AC').judge(job, { ...judgeInput(req), source_code: 'x'.repeat(5 * 1024 * 1024) }),
      (e) => e instanceof ServiceError && e.status === 413 && e.retryable === false);
  });
});

describe('AI Harness thật (TV3) <-> AiHarnessAdapter', { skip: SKIP_A }, () => {
  const key = randomUUID().replace(/-/g, '');
  const epoch = randomUUID();
  const aiDir = path.join(ROOT, 'services/ai-harness');
  const hasSchema = !!env.TV3_SCHEMA_DIR;
  const ports: Record<string, number> = {};
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-smoke-'));
  const adapter = (name: string, k = key) => new AiHarnessAdapter({ baseUrl: `http://127.0.0.1:${ports[name]}`, apiKey: k, timeoutMs: 15000 });
  const junk: AssessRequest = { binding: {}, budget_reservation: { reservation_id: 'x' } };

  before(async () => {
    const script = JSON.parse(fs.readFileSync(path.join(aiDir, 'tests/fixtures/scoring/scripts.json'), 'utf8'));
    const viva = JSON.parse(fs.readFileSync(path.join(aiDir, 'tests/fixtures/viva/high_risk_sum.json'), 'utf8'));
    script.OFFICIAL.push({ status: 'OK', candidate: viva.questions });
    const scriptPath = path.join(tmp, 'mock.json');
    fs.writeFileSync(scriptPath, JSON.stringify(script));
    const start = async (name: string, extra: Record<string, string>) => {
      ports[name] = await freePort();
      launch(env.AI_HARNESS_PYTHON as string, ['-m', 'uvicorn', 'src.main:create_app', '--factory', '--host', '127.0.0.1', '--port', String(ports[name]), '--no-access-log'], aiDir,
        { AI_HARNESS_MODE: 'MOCK', AI_HARNESS_LOCAL_KEY: key, AI_HARNESS_LOCAL_EPOCH: epoch, ...extra });
      await waitLive(ports[name] as number, key);
    };
    await start('plain', {});
    if (hasSchema) await start('assess', { AI_HARNESS_MOCK_SCRIPT: scriptPath, TV3_SCHEMA_DIR: env.TV3_SCHEMA_DIR as string, ...(env.TV3_SNAPSHOT_VECTORS ? { TV3_SNAPSHOT_VECTORS: env.TV3_SNAPSHOT_VECTORS } : {}) });
  });
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  test('chưa bật assessment: live 200, ready 503 not_ready (epoch khớp cấu hình), assess 503 NOT_READY, sai key 401', async () => {
    assert.equal(await adapter('plain').live(), 200);
    const ready = await adapter('plain').ready();
    assert.deepEqual([ready.httpStatus, ready.status, ready.deployment_epoch], [503, 'not_ready', epoch]);
    await assert.rejects(adapter('plain').assess(junk), (e) => e instanceof ServiceError && e.status === 503 && e.code === 'NOT_READY');
    await assert.rejects(adapter('plain', 'sai-key').assess(junk), (e) => e instanceof ServiceError && e.status === 401);
  });

  test('bật assessment (cần TV3_SCHEMA_DIR): ready 200; request sai -> 422 INVALID_REQUEST, không retryable', { skip: !hasSchema && 'đặt TV3_SCHEMA_DIR' }, async () => {
    const ready = await adapter('assess').ready();
    assert.deepEqual([ready.httpStatus, ready.status, ready.deployment_epoch], [200, 'ready', epoch]);
    await assert.rejects(adapter('assess').assess(junk), (e) => e instanceof ServiceError && e.status === 422 && e.code === 'INVALID_REQUEST' && e.retryable === false);
  });

  const vectors = env.TV3_SNAPSHOT_VECTORS;
  test('assess 200 + replay 409 qua adapter (cần TV3_SCHEMA_DIR và TV3_SNAPSHOT_VECTORS)', { skip: !(hasSchema && vectors) && 'đặt TV3_SCHEMA_DIR và TV3_SNAPSHOT_VECTORS (RC2_original.json)' }, async () => {
    const a = adapter('assess');
    const identity = await a.ready();
    const v = JSON.parse(fs.readFileSync(vectors as string, 'utf8').replace(/^\uFEFF/, ''));
    const request = v.structural.find((c: any) => c.expected_valid && c.schema === 'ai_assessment_request.schema.json' && c.payload.mode === 'OFFICIAL').payload;
    const { snapshot, binding, budget_reservation: reservation } = request;
    const example = JSON.parse(fs.readFileSync(path.join(aiDir, 'tests/fixtures/scoring/input.json'), 'utf8'));
    Object.assign(snapshot, { language: 'python', problem_statement: example.problem, source_code: example.source });
    for (const item of [snapshot, snapshot.sandbox_evidence, snapshot.static_evidence]) item.source_sha256 = sha256Hex(example.source);
    request.request_id = randomUUID();
    Object.assign(binding, { job_id: randomUUID(), run_key: randomUUID(), snapshot_sha256: sha256Hex(canonicalJson(snapshot)), deployment_epoch: identity.deployment_epoch, service_instance_id: identity.service_instance_id });
    Object.assign(reservation, { binding, reservation_id: randomUUID(), created_at: new Date().toISOString(), deadline_at: new Date(Date.now() + 120000).toISOString() });
    const out = await a.assess(request);
    const assessment = out.data.assessment as any;
    assert.equal(assessment.total_score, '5.50');
    // Theo README TV3 #28: đủ ba hash (tool_trace) và 2 câu Viva có evidence_lines trong phạm vi source
    const validation = out.data.validation as any;
    assert.equal(validation.status, 'PASSED');
    assert.equal(validation.tool_coverage, 3);
    assert.equal(validation.tool_trace.length, 3);
    for (const t of validation.tool_trace) {
      assert.equal(t.status, 'SUCCESS');
      assert.match(t.result_sha256, /^[0-9a-f]{64}$/);
    }
    assert.equal(assessment.viva_questions.length, 2);
    const lines = (example.source as string).split('\n').length;
    for (const q of assessment.viva_questions) {
      assert.ok(q.evidence_lines.length > 0);
      for (const l of q.evidence_lines) assert.ok(l.from_line >= 1 && l.from_line <= l.to_line && l.to_line <= lines);
    }
    await assert.rejects(a.assess(request), (e) => e instanceof ServiceError && e.status === 409 && e.code === 'RESERVATION_REPLAY');
  });
});
