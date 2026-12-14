// Contract tests cho Mock Similarity + Adapter (Issue #22).
//   node --test test/similarity-contract.test.mjs
// Log UNKNOWN/recovery: logs/similarity_unknown_recovery.log
import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MockSimilarityServer } from '../mock-similarity-server.mjs';
import { POST_PATH, validatePostResponse, validateScanResponse, MalformedResponse } from '../similarity-contract.mjs';
import {
  SimilarityAdapter, Job, JobState, PostNotSent, PostRejected, PostUnknown, ScanNotFound, ScanTimeout,
  ScanTransportError, LiveCallBlocked,
} from '../similarity-adapter.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOG_FILE = path.join(ROOT, 'logs', 'similarity_unknown_recovery.log');
fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
fs.writeFileSync(LOG_FILE, '');
let capture = null;
const logger = (level, event, fields) => {
  const line = `${new Date().toISOString()} ${level.toUpperCase()} ${JSON.stringify({ event, ...fields })}`;
  fs.appendFileSync(LOG_FILE, `${line}\n`);
  capture?.push({ level, event, ...fields });
};
const mark = (name) => fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} TEST ${JSON.stringify({ event: 'TEST', name })}\n`);

const fixture = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures', `${n}.json`), 'utf8'));
const SUBS = [
  { submission_id: 'sub_001', student_id: 'SV01', source_code: 'def solve():\n    return 1\n' },
  { submission_id: 'sub_014', student_id: 'SV14', source_code: 'def solve():\n    return 1\n' },
];
// Body POST đúng mục 2.1 đề Nhóm 1.2
const POST_BODY = { assignment_id: 'asg_01', language: 'python', template_code: 'def solve():\n    pass', submissions: SUBS };
const REPORT_BASE = 'http://localhost:8099'; // khớp fixture

function fakeTime() {
  let t = 0;
  const sleeps = [];
  return { sleeps, sleep: async (ms) => { sleeps.push(ms); t += ms; }, now: () => t };
}

function raw(srv, method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request({ host: srv.host, port: srv.port, method, path: p, headers: { 'Content-Type': 'application/json' } }, (res) => {
      let b = '';
      res.on('data', (c) => { b += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: b, type: res.headers['content-type'] }));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

let srv;
let time;
let events;
const startServer = async (opts = {}) => {
  srv = await new MockSimilarityServer({ hangMs: 1500, reportBase: REPORT_BASE, ...opts }).start();
  return srv;
};
const adapter = (opts = {}) => new SimilarityAdapter(srv.baseUrl, { requestTimeoutMs: 300, sleep: time.sleep, now: time.now, logger, ...opts });

beforeEach((t) => {
  mark(t.name);
  time = fakeTime();
  events = [];
  capture = events;
});
afterEach(async () => {
  capture = null;
  if (srv) await srv.stop();
  srv = null;
});

describe('Mock server theo contract v1', () => {
  test('POST trả 202, scan_id, status processing (khớp fixture)', async () => {
    await startServer();
    const r = await raw(srv, 'POST', POST_PATH, POST_BODY);
    assert.equal(r.status, 202);
    assert.deepEqual(JSON.parse(r.body), fixture('sim_post_202'));
  });

  test('GET processing rồi done, đúng fixture', async () => {
    await startServer({ pollsBeforeDone: 2 });
    await raw(srv, 'POST', POST_PATH, POST_BODY);
    const p = `${POST_PATH}/scan_2026_001`;
    for (let i = 0; i < 2; i += 1) {
      const r = await raw(srv, 'GET', p);
      assert.deepEqual([r.status, JSON.parse(r.body)], [200, fixture('sim_scan_processing')]);
    }
    const done = await raw(srv, 'GET', p);
    assert.deepEqual([done.status, JSON.parse(done.body)], [200, fixture('sim_scan_done')]);
  });

  test('sub_001 đúng JSON mẫu của đề', async () => {
    await startServer({ pollsBeforeDone: 0 });
    await raw(srv, 'POST', POST_PATH, POST_BODY);
    const r = JSON.parse((await raw(srv, 'GET', `${POST_PATH}/scan_2026_001`)).body).results[0];
    assert.deepEqual(
      [r.submission_id, r.max_similarity, r.risk_level, r.matched_with_submission_id, r.matched_lines],
      ['sub_001', 86.5, 'high', 'sub_014', [{ from_line: 12, to_line: 34 }]],
    );
  });

  test('request sai bị từ chối và không lưu', async () => {
    await startServer();
    assert.equal((await raw(srv, 'POST', POST_PATH, '{not json')).status, 400);
    assert.equal((await raw(srv, 'POST', POST_PATH, { assignment_id: 'a', submissions: [] })).status, 422);
    assert.equal((await raw(srv, 'POST', POST_PATH, { ...POST_BODY, submissions: [SUBS[0], SUBS[0]] })).status, 422);
    assert.equal((await raw(srv, 'GET', `${POST_PATH}/scan_nope`)).status, 404);
    assert.equal(srv.postCount, 0);
  });

  test('report_url mở được trang báo cáo mẫu (demo #41)', async () => {
    await startServer({ pollsBeforeDone: 0, reportBase: null });
    await raw(srv, 'POST', POST_PATH, POST_BODY);
    const done = JSON.parse((await raw(srv, 'GET', `${POST_PATH}/scan_2026_001`)).body);
    const url = new URL(done.results[0].report_url);
    assert.equal(url.pathname, '/reports/scan_2026_001/sub_001');
    const page = await raw(srv, 'GET', url.pathname);
    assert.equal(page.status, 200);
    assert.match(page.type, /text\/html/);
    assert.match(page.body, /86\.5%/);
    assert.match(page.body, /class="high"/);
    assert.equal((await raw(srv, 'GET', '/reports/scan_2026_001/sub_999')).status, 404);
    assert.equal((await raw(srv, 'GET', '/reports/scan_x/sub_001')).status, 404);
  });

  test('report không bị chèn HTML từ student_id/submission_id', async () => {
    await startServer({ pollsBeforeDone: 0 });
    const subs = [{ submission_id: 'sub_x1', student_id: '<script>alert(1)</script>', source_code: 'x = 1' }];
    await raw(srv, 'POST', POST_PATH, { ...POST_BODY, submissions: subs });
    const page = await raw(srv, 'GET', '/reports/scan_2026_001/sub_x1');
    assert.equal(page.status, 200);
    assert.ok(!page.body.includes('<script>'));
    assert.match(page.body, /&lt;script&gt;/);
  });
});

describe('Adapter: luồng thường', () => {
  test('submit + wait, poll 3–5 giây, kết quả theo submission_id', async () => {
    await startServer({ pollsBeforeDone: 2 });
    const a = adapter();
    const job = await a.submit('asg_01', SUBS);
    assert.deepEqual([job.state, job.scan_id], [JobState.PROCESSING, 'scan_2026_001']);
    const res = await a.wait(job);
    assert.equal(job.state, JobState.DONE);
    assert.deepEqual(Object.keys(res).sort(), ['sub_001', 'sub_014']);
    assert.deepEqual(res.sub_001, fixture('sim_scan_done').results[0]);
    assert.equal(time.sleeps.length, 2);
    assert.ok(time.sleeps.every((ms) => ms >= 3000 && ms <= 5000));
    assert.deepEqual(job.toJSON(), fixture('sim_job_done'));
  });

  test('pollIntervalMs ngoài 3000–5000 bị từ chối', async () => {
    await startServer();
    for (const bad of [1000, 2999, 5001, 10000]) assert.throws(() => adapter({ pollIntervalMs: bad }), RangeError);
  });

  test('POST bị từ chối 422', async () => {
    await startServer();
    await assert.rejects(adapter().submit('asg_01', []), (e) => e instanceof PostRejected && e.status === 422);
  });

  test('scan_id không tồn tại -> ScanNotFound', async () => {
    await startServer();
    const a = adapter();
    const job = await a.submit('asg_01', SUBS);
    job.scan_id = 'scan_khong_ton_tai';
    await assert.rejects(a.wait(job), ScanNotFound);
  });

  test('không gọi Live: host không phải loopback bị chặn', () => {
    assert.throws(() => new SimilarityAdapter('https://similarity.example.com'), LiveCallBlocked);
    assert.throws(() => new SimilarityAdapter('http://10.0.0.5:8099'), LiveCallBlocked);
    for (const ok of ['http://localhost:8099', 'http://127.0.0.1:8099', 'http://[::1]:8099']) {
      assert.doesNotThrow(() => new SimilarityAdapter(ok));
    }
  });
});

describe('POST_UNKNOWN: không tự gửi lại', () => {

  test('timeout sau khi server đã lưu', async () => {
    await startServer({ postMode: 'hang_after_store' });
    const a = adapter();
    let job;
    await assert.rejects(a.submit('asg_01', SUBS), (e) => { job = e.job; return e instanceof PostUnknown && e.reason === 'timeout'; });
    assert.equal(events.find((e) => e.event === 'post_unknown').auto_resend, false);
    await assert.rejects(a.wait(job), PostUnknown);
    assert.equal(srv.postCount, 1);
    assert.deepEqual(job.toJSON(), fixture('sim_job_post_unknown'));
  });

  for (const [name, mode, reason, stored] of [
    ['kết nối bị đứt sau khi server đã lưu', 'drop_after_store', 'connection_lost', 1],
    ['kết nối bị đứt trước khi server lưu (client không phân biệt được)', 'drop_before_store', 'connection_lost', 0],
    ['HTTP 500 sau khi server đã lưu', 'http500_after_store', 'http_5xx', 1],
    ['202 nhưng thiếu scan_id', 'malformed_202', 'malformed_post_response', 1],
  ]) {
    test(name, async () => {
      await startServer({ postMode: mode });
      const a = adapter();
      let job;
      await assert.rejects(a.submit('asg_01', SUBS), (e) => { job = e.job; return e instanceof PostUnknown && e.reason === reason; });
      assert.equal(job.state, JobState.POST_UNKNOWN);
      assert.equal(events.find((e) => e.event === 'post_unknown').auto_resend, false);
      await assert.rejects(a.wait(job), PostUnknown);
      assert.equal(srv.postCount, stored);
    });
  }

  test('kết nối bị từ chối (chưa gửi) -> PostNotSent, an toàn để gửi lại', async () => {
    await startServer();
    await srv.stop();
    const a = adapter();
    await assert.rejects(a.submit('asg_01', SUBS), PostNotSent);
    assert.ok(events.some((e) => e.event === 'post_not_sent' && e.safe_to_resend === true));
  });

  test('recovery: resolveUnknown(scan_id) nối lại polling, không POST lại', async () => {
    await startServer({ postMode: 'drop_after_store', pollsBeforeDone: 1 });
    const a = adapter();
    let job;
    await assert.rejects(a.submit('asg_01', SUBS), (e) => { job = e.job; return e instanceof PostUnknown; });
    assert.throws(() => a.resolveUnknown(new Job('job_x', 'asg_01', []), 'x')); // state NEW
    a.resolveUnknown(job, 'scan_2026_001'); // scan_id lấy từ nhóm 1.1 sau khi xác minh
    const res = await a.wait(job);
    assert.equal(job.state, JobState.DONE);
    assert.deepEqual(Object.keys(res).sort(), ['sub_001', 'sub_014']);
    assert.equal(srv.postCount, 1);
    assert.deepEqual(job.history, ['NEW', 'POST_UNKNOWN', 'PROCESSING', 'DONE']);
    assert.ok(events.some((e) => e.event === 'unknown_resolved_with_scan_id'));
  });

  test('recovery: resend chỉ chạy khi có xác nhận chưa-nhận', async () => {
    await startServer({ postMode: 'drop_before_store', pollsBeforeDone: 0 });
    const a = adapter();
    let job;
    await assert.rejects(a.submit('asg_01', SUBS), (e) => { job = e.job; return e instanceof PostUnknown; });
    await assert.rejects(a.resend(job), /confirmNotReceived/);
    assert.equal(srv.postCount, 0);
    srv.postMode = 'ok'; // server hồi phục, đã xác minh bên kia KHÔNG nhận
    await a.resend(job, { confirmNotReceived: true });
    assert.equal(srv.postCount, 1);
    await a.wait(job);
    assert.deepEqual(job.history, ['NEW', 'POST_UNKNOWN', 'NEW', 'PROCESSING', 'DONE']);
    assert.ok(events.some((e) => e.event === 'resend_confirmed' && e.confirm_not_received === true));
  });
});

describe('GET: timeout, sai cấu trúc', () => {
  test('timeout từng request -> retry rồi ScanTimeout', async () => {
    await startServer({ getMode: 'hang' });
    const a = adapter({ maxGetRetries: 1 });
    const job = await a.submit('asg_01', SUBS);
    await assert.rejects(a.wait(job), (e) => e instanceof ScanTimeout && e.reason === 'request_timeout');
    assert.equal(job.state, JobState.TIMEOUT);
    assert.equal(srv.getCount, 2); // 1 lần + 1 retry
    assert.equal(srv.postCount, 1); // GET lỗi không kéo theo POST lại
  });

  test('kẹt ở processing -> quá hạn tổng (deadline)', async () => {
    await startServer({ getMode: 'stuck' });
    const a = adapter({ pollDeadlineMs: 20000 });
    const job = await a.submit('asg_01', SUBS);
    await assert.rejects(a.wait(job), (e) => e instanceof ScanTimeout && e.reason === 'deadline_exceeded');
    assert.ok(time.sleeps.every((ms) => ms >= 3000 && ms <= 5000));
    assert.equal(srv.postCount, 1);
  });

  test('GET trả không phải JSON -> MalformedResponse', async () => {
    await startServer({ getMode: 'malformed_json' });
    const a = adapter();
    const job = await a.submit('asg_01', SUBS);
    await assert.rejects(a.wait(job), MalformedResponse);
    assert.equal(job.state, JobState.FAILED);
  });

  test('GET done sai cấu trúc -> MalformedResponse, không POST lại', async () => {
    await startServer({ getMode: 'malformed_done', pollsBeforeDone: 0 });
    const a = adapter();
    const job = await a.submit('asg_01', SUBS);
    await assert.rejects(a.wait(job), MalformedResponse);
    assert.equal(srv.postCount, 1);
  });

  test('lỗi kết nối khi GET (server tắt) -> ScanTransportError', async () => {
    await startServer();
    const a = adapter({ maxGetRetries: 1 });
    const job = await a.submit('asg_01', SUBS);
    await srv.stop();
    await assert.rejects(a.wait(job), ScanTransportError);
  });
});

describe('Validator', () => {
  const good = () => structuredClone(fixture('sim_scan_done'));
  const ids = ['sub_001', 'sub_014'];

  test('fixture hợp lệ đều qua', () => {
    validateScanResponse(good(), 'scan_2026_001', ids);
    validateScanResponse(fixture('sim_scan_processing'), 'scan_2026_001');
    validatePostResponse(fixture('sim_post_202'));
  });

  test('các biến thể sai cấu trúc đều bị từ chối', () => {
    const r0 = (b) => b.results[0];
    const cases = {
      'scan_id sai': (b) => { b.scan_id = 'scan_khac'; },
      'status lạ': (b) => { b.status = 'finished'; },
      'thiếu results': (b) => { delete b.results; },
      'results là object': (b) => { b.results = {}; },
      'similarity > 100': (b) => { r0(b).max_similarity = 150; },
      'similarity âm': (b) => { r0(b).max_similarity = -1; },
      'similarity là string': (b) => { r0(b).max_similarity = '86.5'; },
      'similarity NaN': (b) => { r0(b).max_similarity = Number.NaN; },
      'risk_level lạ': (b) => { r0(b).risk_level = 'critical'; },
      'thiếu report_url': (b) => { delete r0(b).report_url; },
      'matched_lines sai thứ tự': (b) => { r0(b).matched_lines = [{ from_line: 40, to_line: 12 }]; },
      'matched_lines là số': (b) => { r0(b).matched_lines = [12, 34]; },
      'matched_lines from_line = 0': (b) => { r0(b).matched_lines = [{ from_line: 0, to_line: 3 }]; },
      'matched_with là số': (b) => { r0(b).matched_with_submission_id = 14; },
      'submission_id trùng': (b) => { b.results[1].submission_id = 'sub_001'; },
      'thiếu bài': (b) => { b.results.pop(); },
      'thừa bài': (b) => { b.results.push({ ...b.results[0], submission_id: 'sub_999' }); },
    };
    for (const [name, mutate] of Object.entries(cases)) {
      const b = good();
      mutate(b);
      assert.throws(() => validateScanResponse(b, 'scan_2026_001', ids), MalformedResponse, name);
    }
  });

  test('POST response sai', () => {
    for (const bad of [{}, { status: 'processing' }, { scan_id: '', status: 'processing' }, { scan_id: 's1', status: 'done' }, [], null]) {
      assert.throws(() => validatePostResponse(bad), MalformedResponse, JSON.stringify(bad));
    }
  });
});
