// Adapter Judge/Static + AI Harness với fixture RC1 chính thức trong repo và STUB loopback (không phải server TV1/TV3).
// Stub chỉ dùng để chứng minh logic ánh xạ lỗi/kiểm identity của adapter; bằng chứng server thật ở tests/integration/internal-services.http.test.ts.
import test, { describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import {
  ContractViolation, DispatchRejected, ServiceError, TransportNotSent, TransportUnknown,
} from '../../src/integrations/shared/internal-http.js';
import type { JobRow } from '../../src/integrations/shared/job-dispatch.js';
import { JudgeAdapter, type JudgeInput } from '../../src/integrations/judge/judge-adapter.js';
import { AiHarnessAdapter, type AssessRequest } from '../../src/integrations/ai-harness/ai-harness-adapter.js';

const ROOT = path.resolve(process.cwd(), '../..');
const FX = path.join(ROOT, 'services/judge/tests/contract/fixtures/v1.1');
const fx = (name: string) => JSON.parse(fs.readFileSync(path.join(FX, name), 'utf8').replace(/^\uFEFF/, '')) as Record<string, any>;
const KEY = 'unit-test-key';

for (const stage of ['JUDGE', 'STATIC'] as const) {
  test(stage + ': stale fixture cannot replace the current generation or fencing token', async () => {
    const request = fx('judge_request.json');
    const response = fx('judge_response_ac.json');
    const job = { ...jobFrom(request, stage), generation: 2, fencing_token: 8n };
    let sent: Record<string, unknown> = {};
    const baseUrl = await stub((_req, body, res) => {
      sent = JSON.parse(body);
      send(res, 200, response);
    });
    const adapter = new JudgeAdapter({ baseUrl, apiKey: KEY });
    const stale = { ...inputFrom(request), generation: 1, fencing_token: '1' };
    await assert.rejects(stage === 'JUDGE' ? adapter.judge(job, stale) : adapter.static(job, stale),
      { code: 'IDENTITY_MISMATCH' });
    assert.equal(sent.generation, 2);
    assert.equal(sent.fencing_token, '8');
  });
}

type Handler = (req: IncomingMessage, body: string, res: ServerResponse) => void;
const servers: http.Server[] = [];
async function stub(handler: Handler): Promise<string> {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => handler(req, Buffer.concat(chunks).toString('utf8'), res));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const send = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(text);
};
after(() => { for (const s of servers) s.close(); });

const jobFrom = (req: Record<string, any>, stage: 'JUDGE' | 'STATIC' = 'JUDGE'): JobRow => ({
  id: req.job_id, job_key: `${stage}:${req.submission_id}:gen1`, stage, submission_id: req.submission_id, scan_batch_id: null,
  state: 'RUNNING', generation: req.generation, fencing_token: BigInt(req.fencing_token), execution_epoch: req.deployment_epoch,
});
const inputFrom = (req: Record<string, any>): JudgeInput => {
  const { schema_version, job_id, generation, fencing_token, submission_id, deployment_epoch, ...rest } = req; // eslint-disable-line @typescript-eslint/no-unused-vars
  return rest as JudgeInput;
};

describe('Judge: Job DTO -> request tái tạo ĐÚNG fixture RC1; response fixture được chấp nhận', () => {
  const pairs: [string, string][] = [
    ['judge_request.json', 'judge_response_ac.json'], ['judge_request.json', 'judge_response_wa.json'],
    ['judge_request.json', 'judge_response_ce.json'], ['judge_request_multi.json', 'judge_response_multi.json'],
    ['judge_request_python.json', 'judge_response_python_ac.json'],
  ];
  for (const [reqFile, resFile] of pairs) {
    test(`${reqFile} + ${resFile}`, async () => {
      const request = fx(reqFile);
      const response = fx(resFile);
      let seen: Record<string, unknown> = {};
      let seenKey: string | undefined;
      const baseUrl = await stub((req, body, res) => { seen = JSON.parse(body); seenKey = req.headers['x-internal-api-key'] as string; send(res, 200, response); });
      const adapter = new JudgeAdapter({ baseUrl, apiKey: KEY });
      const out = await adapter.judge(jobFrom(request), inputFrom(request));
      assert.deepEqual(seen, request); // request sinh từ Job DTO trùng fixture
      assert.equal(seenKey, KEY);
      assert.deepEqual(out.data, response.data);

      // Regression: input có chứa generation/fencing_token khác cũng không được ghi đè identity từ Job DTO
      const poisoned = {
        ...inputFrom(request),
        job_id: '99999999-9999-4999-8999-999999999999',
        generation: 99,
        fencing_token: '999',
        submission_id: '88888888-8888-4888-8888-888888888888',
        deployment_epoch: '77777777-7777-4777-8777-777777777777',
        schema_version: '0.9',
      } as unknown as JudgeInput;
      const outRetry = await adapter.judge(jobFrom(request), poisoned);
      assert.deepEqual(seen, request);
      assert.equal(outRetry.requestSent.generation, request.generation);
      assert.equal(outRetry.requestSent.fencing_token, request.fencing_token);
    });
  }

  test('technical_error.json (503 JUDGE_UNAVAILABLE, retryable) -> ServiceError, không có bằng chứng', async () => {
    const err = fx('technical_error.json');
    const request = fx('judge_request.json');
    const baseUrl = await stub((_q, _b, res) => send(res, 503, err));
    await assert.rejects(new JudgeAdapter({ baseUrl, apiKey: KEY }).judge(jobFrom(request), inputFrom(request)),
      (e) => e instanceof ServiceError && e.status === 503 && e.retryable === true && e.code === err.error.code && e.requestId === err.request_id);
  });
});

describe('Judge/Static: ánh xạ lỗi và kiểm identity (stub)', () => {
  const request = fx('judge_request.json');
  const ok = fx('judge_response_ac.json');
  const run = async (handler: Handler) => {
    const baseUrl = await stub(handler);
    return new JudgeAdapter({ baseUrl, apiKey: KEY, timeoutMs: 400 }).judge(jobFrom(request), inputFrom(request));
  };
  const errBody = (code: string, retryable: boolean) => ({ success: false, error: { code, message: 'm', retryable }, request_id: 'req-1' });

  test('401/413/422/500 không retryable; 503 retryable (bảng lỗi RC1)', async () => {
    for (const [status, code, retryable] of [[401, 'UNAUTHORIZED', false], [413, 'PAYLOAD_TOO_LARGE', false], [422, 'INVALID_REQUEST', false],
      [500, 'INTERNAL_ERROR', false], [503, 'STATIC_UNAVAILABLE', true]] as const) {
      await assert.rejects(run((_q, _b, res) => send(res, status, errBody(code, retryable))),
        (e) => e instanceof ServiceError && e.status === status && e.code === code && e.retryable === retryable);
    }
  });

  test('lỗi sai Error schema -> ContractViolation (không đoán retryable)', async () => {
    await assert.rejects(run((_q, _b, res) => send(res, 503, { error: 'x' })), (e) => e instanceof ContractViolation && e.code === 'ERROR_BODY_INVALID');
  });

  test('200 nhưng sai identity / thứ tự test / số test / envelope / JSON -> ContractViolation', async () => {
    const mutate = (fn: (d: any) => void) => { const c = structuredClone(ok); fn(c.data); return c; };
    const cases: [string, unknown, string][] = [
      ['job_id khác', mutate((d) => { d.job_id = '99999999-9999-4999-8999-999999999999'; }), 'IDENTITY_MISMATCH'],
      ['fencing_token khác', mutate((d) => { d.fencing_token = '2'; }), 'IDENTITY_MISMATCH'],
      ['generation khác', mutate((d) => { d.generation = 2; }), 'IDENTITY_MISMATCH'],
      ['deployment_epoch khác', mutate((d) => { d.deployment_epoch = '55555555-5555-4555-8555-555555555555'; }), 'IDENTITY_MISMATCH'],
      ['test_set_hash khác', mutate((d) => { d.test_set_hash = 'a'.repeat(64); }), 'IDENTITY_MISMATCH'],
      ['sai ID test', mutate((d) => { d.test_results[0].test_case_id = '99999999-9999-4999-8999-999999999999'; }), 'TEST_ORDER_MISMATCH'],
      ['thiếu test_results', mutate((d) => { d.test_results = []; }), 'TEST_COUNT_MISMATCH'],
      ['schema_version khác', mutate((d) => { d.schema_version = '1.0'; }), 'SCHEMA_VERSION_MISMATCH'],
      ['thiếu envelope', { data: ok.data }, 'RESPONSE_ENVELOPE_INVALID'],
      ['không phải JSON', '<html>bad gateway</html>', 'RESPONSE_NOT_JSON'],
    ];
    for (const [name, body, code] of cases) {
      await assert.rejects(run((_q, _b, res) => send(res, 200, body)), (e) => e instanceof ContractViolation && e.code === code, name);
    }
  });

  test('chưa kết nối -> TransportNotSent (an toàn gửi lại); timeout -> TransportUnknown (chưa rõ)', async () => {
    const closed = http.createServer();
    await new Promise<void>((r) => closed.listen(0, '127.0.0.1', r));
    const port = (closed.address() as AddressInfo).port;
    await new Promise<void>((r) => closed.close(() => r()));
    await assert.rejects(new JudgeAdapter({ baseUrl: `http://127.0.0.1:${port}`, apiKey: KEY }).judge(jobFrom(request), inputFrom(request)), TransportNotSent);
    await assert.rejects(run(() => { /* không bao giờ trả lời */ }), TransportUnknown);
  });

  test('job thiếu execution_epoch bị reject TRƯỚC khi gọi mạng (không phải lỗi kết nối)', async () => {
    const adapter = new JudgeAdapter({ baseUrl: 'http://127.0.0.1:9', apiKey: KEY }); // cổng không có ai nghe
    await assert.rejects(adapter.judge({ ...jobFrom(request), execution_epoch: null }, inputFrom(request)),
      (e) => e instanceof DispatchRejected && e.code === 'EXECUTION_EPOCH_MISSING');
  });

  test('chặn host không phải loopback và thiếu key', () => {
    assert.throws(() => new JudgeAdapter({ baseUrl: 'http://example.com', apiKey: KEY }), (e) => e instanceof DispatchRejected && e.code === 'NON_LOOPBACK_BLOCKED');
    assert.throws(() => new JudgeAdapter({ baseUrl: 'http://127.0.0.1:1', apiKey: '' }), (e) => e instanceof DispatchRejected && e.code === 'API_KEY_MISSING');
  });

  test('Static: request từ Job DTO, identity 6 trường được kiểm', async () => {
    const id = { job_id: request.job_id, generation: 1, fencing_token: '1', submission_id: request.submission_id, source_sha256: request.source_sha256, deployment_epoch: request.deployment_epoch };
    const resp = { success: true, data: { schema_version: '1.1', ...id, parse_status: 'OK' } };
    let seen: any;
    const baseUrl = await stub((_q, body, res) => { seen = JSON.parse(body); send(res, 200, resp); });
    const adapter = new JudgeAdapter({ baseUrl, apiKey: KEY });
    const out = await adapter.static(jobFrom(request, 'STATIC'), { source_sha256: request.source_sha256, language: 'cpp', source_code: request.source_code });
    assert.deepEqual(seen, { schema_version: '1.1', ...id, language: 'cpp', source_code: request.source_code });
    assert.equal(out.data.parse_status, 'OK');

    // Regression: input có chứa generation/fencing_token khác cũng không được ghi đè identity từ Job DTO
    const poisonedStatic = {
      source_sha256: request.source_sha256,
      language: 'cpp' as const,
      source_code: request.source_code,
      job_id: '99999999-9999-4999-8999-999999999999',
      generation: 99,
      fencing_token: '999',
      submission_id: '88888888-8888-4888-8888-888888888888',
      deployment_epoch: '77777777-7777-4777-8777-777777777777',
      schema_version: '0.9',
    };
    const outRetry = await adapter.static(jobFrom(request, 'STATIC'), poisonedStatic);
    assert.deepEqual(seen, { schema_version: '1.1', ...id, language: 'cpp', source_code: request.source_code });
    assert.equal(outRetry.requestSent.generation, 1);
    assert.equal(outRetry.requestSent.fencing_token, '1');
  });
});

describe('AI Harness adapter (stub, ai_error/ai_readiness theo RC2)', () => {
  const E = '31c6c809-6de2-46df-bdbc-b4de427785aa';
  const I = 'be07fdeb-4c14-4f12-82b6-84b0879e2e2b';
  const binding = { job_id: '11111111-1111-4111-8111-111111111111', generation: 1, run_key: 'run-1', snapshot_sha256: 'a'.repeat(64) };
  const request: AssessRequest = { binding, budget_reservation: { reservation_id: 'rsv-1' }, mode: 'OFFICIAL' };
  const okBody = { success: true, data: { binding, reservation_id: 'rsv-1', validation: { status: 'PASSED' }, assessment: {} } };
  const adapterFor = async (h: Handler) => new AiHarnessAdapter({ baseUrl: await stub(h), apiKey: KEY, timeoutMs: 400 });

  test('ready: 200 ready / 503 not_ready đều hợp lệ; lệch mã-trạng thái là vi phạm', async () => {
    const a = await adapterFor((_q, _b, res) => send(res, 200, { status: 'ready', deployment_epoch: E, service_instance_id: I }));
    assert.deepEqual(await a.ready(), { httpStatus: 200, status: 'ready', deployment_epoch: E, service_instance_id: I });
    const b = await adapterFor((_q, _b, res) => send(res, 503, { status: 'not_ready', deployment_epoch: E, service_instance_id: I }));
    assert.equal((await b.ready()).httpStatus, 503);
    const c = await adapterFor((_q, _b, res) => send(res, 200, { status: 'not_ready', deployment_epoch: E, service_instance_id: I }));
    await assert.rejects(c.ready(), (e) => e instanceof ContractViolation && e.code === 'READINESS_INVALID');
  });

  test('assess 200: gửi X-Request-ID, kiểm binding + reservation + validation PASSED', async () => {
    let rid: string | undefined;
    let sent: any;
    const a = await adapterFor((req, body, res) => { rid = req.headers['x-request-id'] as string; sent = JSON.parse(body); send(res, 200, okBody, { 'X-Request-ID': rid }); });
    const out = await a.assess({ ...request, request_id: 'req-abc' });
    assert.equal(rid, 'req-abc');
    assert.equal(sent.request_id, 'req-abc');
    assert.equal(out.requestId, 'req-abc');
  });

  test('assess 200 sai binding / reservation / validation / X-Request-ID -> ContractViolation', async () => {
    const variants: [string, (b: any) => void, string][] = [
      ['binding', (b) => { b.data.binding = { ...binding, generation: 2 }; }, 'BINDING_MISMATCH'],
      ['reservation', (b) => { b.data.reservation_id = 'rsv-2'; }, 'RESERVATION_MISMATCH'],
      ['validation', (b) => { b.data.validation.status = 'FAILED'; }, 'VALIDATION_NOT_PASSED'],
    ];
    for (const [name, fn, code] of variants) {
      const body = structuredClone(okBody);
      fn(body);
      const a = await adapterFor((req, _b, res) => send(res, 200, body, { 'X-Request-ID': req.headers['x-request-id'] as string }));
      await assert.rejects(a.assess(request), (e) => e instanceof ContractViolation && e.code === code, name);
    }
    const wrongHeader = await adapterFor((_q, _b, res) => send(res, 200, okBody, { 'X-Request-ID': 'other' }));
    await assert.rejects(wrongHeader.assess(request), (e) => e instanceof ContractViolation && e.code === 'REQUEST_ID_MISMATCH');
  });

  test('lỗi RC2: 409 RESERVATION_REPLAY / 422 / 503 NOT_READY ánh xạ ServiceError (request_id nằm trong error)', async () => {
    for (const [status, code, retryable] of [[409, 'RESERVATION_REPLAY', false], [422, 'INVALID_REQUEST', false], [503, 'NOT_READY', true]] as const) {
      const a = await adapterFor((req, _b, res) => {
        const id = req.headers['x-request-id'] as string;
        send(res, status, { success: false, error: { code, request_id: id, message: 'm', retryable }, attempt: null }, { 'X-Request-ID': id });
      });
      await assert.rejects(a.assess(request), (e) => e instanceof ServiceError && e.status === status && e.code === code && e.retryable === retryable);
    }
    const bad = await adapterFor((_q, _b, res) => send(res, 422, { success: false, error: { code: 'X', request_id: 'khac', message: 'm', retryable: false } }, { 'X-Request-ID': 'khac' }));
    await assert.rejects(bad.assess({ ...request, request_id: 'mine' }), (e) => e instanceof ContractViolation && e.code === 'REQUEST_ID_MISMATCH');
  });

  test('request_id sai ký tự bị từ chối trước khi gửi', async () => {
    const a = new AiHarnessAdapter({ baseUrl: 'http://127.0.0.1:9', apiKey: KEY });
    await assert.rejects(a.assess({ ...request, request_id: 'có dấu cách' }), (e) => e instanceof ContractViolation && e.code === 'REQUEST_ID_INVALID');
  });
});