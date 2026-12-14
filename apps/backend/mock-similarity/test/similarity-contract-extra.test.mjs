// Contract test bổ sung (Issue #22): body POST theo mục 2.1, quy tắc kết quả theo schema DB (bản REVIEW),
// GET failed/401/429/503, lưu bền + restart, ánh xạ scan_attempts. Tên test gắn thẻ MOCK-xx của đặc tả kịch bản.
// Không ghi vào logs/similarity_unknown_recovery.log (file đó do similarity-contract.test.mjs sở hữu).
import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MockSimilarityServer } from '../mock-similarity-server.mjs';
import { POST_PATH, validatePostPayload, validateScanResponse, riskLevel, MalformedResponse } from '../similarity-contract.mjs';
import {
  SimilarityAdapter, JobState, PostUnknown, PostRejected, AuthError, RemoteFailed, ScanTimeout,
  ScanTransportError, dbStatus, toAttemptRow,
} from '../similarity-adapter.mjs';

const CODE = 'def solve():\n    SENTINEL_SOURCE_CODE\n';
const SUBS = [
  { submission_id: 'sub_001', student_id: 'SV01', source_code: CODE },
  { submission_id: 'sub_014', student_id: 'SV14', source_code: CODE },
];
const TEMPLATE = 'def solve():\n    pass';
const REPORT_BASE = 'http://localhost:8099';
const DB_STATUSES = ['PENDING', 'POST_UNKNOWN', 'PROCESSING', 'DONE', 'FAILED', 'TECHNICAL_FAILED'];

class Crash extends Error {}
const realDelay = (ms) => new Promise((r) => setTimeout(r, ms));

let srv;
let time;
let events;
let tmp;
const fakeTime = () => {
  let t = 0;
  const sleeps = [];
  return { sleeps, sleep: async (ms) => { sleeps.push(ms); t += ms; }, now: () => t };
};
const startServer = async (opts = {}) => {
  srv = await new MockSimilarityServer({ hangMs: 1500, reportBase: REPORT_BASE, ...opts }).start();
  return srv;
};
const logger = (level, event, fields) => events.push({ level, event, ...fields });
const adapter = (opts = {}) => new SimilarityAdapter(srv.baseUrl, { requestTimeoutMs: 300, sleep: time.sleep, now: time.now, logger, ...opts });
const submit = (a, subs = SUBS) => a.submit('BT01', subs, { language: 'python', templateCode: TEMPLATE });

beforeEach(() => {
  time = fakeTime();
  events = [];
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sim-extra-'));
});
afterEach(async () => {
  if (srv) await srv.stop();
  srv = null;
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('Body POST theo mục 2.1 đề Nhóm 1.2', () => {
  test('adapter gửi đúng assignment_id, language, template_code, submissions[source_code]', async () => {
    await startServer();
    await submit(adapter());
    assert.deepEqual(srv.scans.get('scan_2026_001').request, {
      assignment_id: 'BT01', language: 'python', template_code: TEMPLATE, submissions: SUBS,
    });
  });

  test('validator POST từ chối body thiếu/sai các field của mục 2.1', () => {
    const good = { assignment_id: 'BT01', language: 'python', template_code: TEMPLATE, submissions: SUBS };
    assert.equal(validatePostPayload(good), null);
    const cases = [
      [{ ...good, language: undefined }, 'language_invalid'],
      [{ ...good, language: 'java' }, 'language_invalid'],
      [{ ...good, template_code: undefined }, 'template_code_required'],
      [{ ...good, template_code: 5 }, 'template_code_required'],
      [{ ...good, submissions: [{ submission_id: 's', student_id: 'S' }] }, 'source_code_required'],
      [{ ...good, submissions: [{ submission_id: 's', student_id: 'S', source_code: '  ' }] }, 'source_code_required'],
      [{ ...good, assignment_id: '' }, 'assignment_id_required'],
    ];
    for (const [body, want] of cases) assert.equal(validatePostPayload(body), want, want);
  });

  test('log và state file KHÔNG chứa source_code', async () => {
    await startServer();
    const file = path.join(tmp, 'state.json');
    const a = adapter({ stateFile: file });
    const job = await submit(a);
    await a.wait(job);
    assert.ok(!JSON.stringify(events).includes('SENTINEL_SOURCE_CODE'));
    assert.ok(!fs.readFileSync(file, 'utf8').includes('SENTINEL_SOURCE_CODE'));
  });
});

describe('Quy tắc kết quả theo schema DB (MOCK-01..08, 15)', () => {
  const rejects = [
    ['MOCK-04 high-missing-lines', 'high_missing_lines', 'HIGH_MISSING_LINES'],
    ['MOCK-05 missing-member', 'drop_member', 'MISSING_MEMBER'],
    ['MOCK-06 duplicate-member', 'duplicate_member', 'DUPLICATE_MEMBER'],
    ['MOCK-07 student-mismatch', 'student_mismatch', 'STUDENT_MISMATCH'],
    ['MOCK-08 score-out-of-range', 'score_out_of_range', 'SCORE_OUT_OF_RANGE'],
  ];
  for (const [name, getMode, code] of rejects) {
    test(`${name}: từ chối batch (${code}), giữ scan_id, không POST lại`, async () => {
      await startServer({ getMode, pollsBeforeDone: 0 });
      const a = adapter();
      const job = await submit(a);
      await assert.rejects(a.wait(job), (e) => e instanceof MalformedResponse && e.code === code);
      assert.equal(job.state, JobState.FAILED);
      assert.equal(job.scan_id, 'scan_2026_001');
      assert.equal(srv.postCount, 1);
      assert.equal(toAttemptRow(job, { attemptId: 'a', scanBatchId: 'b', providerEndpointId: 'e' }).error_code, code);
    });
  }

  test('MOCK-01 all-low: mọi bài low, qua validator', async () => {
    await startServer({ scenario: 'all_low', pollsBeforeDone: 0 });
    const a = adapter();
    const subs = ['sub_001', 'sub_002', 'sub_003'].map((id, i) => ({ submission_id: id, student_id: `SV0${i + 1}`, source_code: CODE }));
    const res = await a.wait(await submit(a, subs));
    assert.deepEqual(Object.values(res).map((r) => r.risk_level), ['low', 'low', 'low']);
  });

  test('MOCK-02 mixed-risk: có đủ low/medium/high, high có dòng cụ thể', async () => {
    await startServer({ scenario: 'mixed', pollsBeforeDone: 0 });
    const a = adapter();
    const subs = ['sub_a', 'sub_b', 'sub_c'].map((id, i) => ({ submission_id: id, student_id: `SV0${i + 1}`, source_code: CODE }));
    const res = await a.wait(await submit(a, subs));
    assert.deepEqual(Object.values(res).map((r) => r.risk_level), ['low', 'medium', 'high']);
    assert.ok(res.sub_c.matched_lines.length > 0 && res.sub_c.ai_explanation.length > 0);
  });

  test('MOCK-03 grounded-high: cặp mẫu high kèm matched_lines + ai_explanation cho AI Harness', async () => {
    await startServer({ pollsBeforeDone: 0 });
    const a = adapter();
    const res = await a.wait(await submit(a));
    for (const r of Object.values(res)) {
      assert.equal(r.risk_level, 'high');
      assert.ok(r.matched_lines.length > 0 && r.matched_with_submission_id && r.ai_explanation);
    }
  });

  test('MOCK-15 singleton: không match, 0, [] hợp lệ', async () => {
    await startServer({ pollsBeforeDone: 0 });
    const a = adapter();
    const res = await a.wait(await submit(a, [SUBS[0]]));
    assert.deepEqual(
      [res.sub_001.matched_with_submission_id, res.sub_001.max_similarity, res.sub_001.matched_lines, res.sub_001.risk_level],
      [null, 0, [], 'low'],
    );
  });

  test('validator: các tổ hợp vi phạm CHECK similarity_results bị từ chối đúng mã', () => {
    const base = () => ({
      scan_id: 's', status: 'done',
      results: [{ submission_id: 'a', student_id: 'S1', max_similarity: 50, matched_with_submission_id: 'b', matched_lines: [], ai_explanation: 'x', risk_level: 'medium', report_url: 'http://x/r' }],
    });
    const tryWith = (patch) => {
      const b = base();
      Object.assign(b.results[0], patch);
      try { validateScanResponse(b, 's', ['a']); return null; } catch (e) { return e.code; }
    };
    assert.equal(tryWith({}), null); // medium có match, không cần dòng
    assert.equal(tryWith({ matched_with_submission_id: null }), 'NO_MATCH_REQUIRES_ZERO_AND_NO_LINES');
    assert.equal(tryWith({ matched_with_submission_id: null, max_similarity: 0, risk_level: 'high' }), 'HIGH_MISSING_MATCH');
    assert.equal(tryWith({ risk_level: 'high' }), 'HIGH_MISSING_LINES');
    assert.equal(tryWith({ report_url: '  ' }), 'REPORT_URL_INVALID');
    assert.equal(tryWith({ max_similarity: -1 }), 'SCORE_OUT_OF_RANGE');
  });

  test('ngưỡng rủi ro là cấu hình (mục 2.3 "vượt ngưỡng cài đặt"), mặc định của mock chỉ mô phỏng', () => {
    assert.equal(riskLevel(65), 'medium');
    assert.equal(riskLevel(65, { high: 60, medium: 30 }), 'high');
    assert.equal(riskLevel(5, { high: 60, medium: 30 }), 'low');
  });
});

describe('GET failed / xác thực / giới hạn tải (MOCK-09, 13, 14)', () => {
  test('MOCK-09 remote-failed: dừng, giữ scan_id, ánh xạ FAILED', async () => {
    await startServer({ getMode: 'failed', pollsBeforeDone: 0 });
    const a = adapter();
    const job = await submit(a);
    await assert.rejects(a.wait(job), RemoteFailed);
    assert.deepEqual([job.state, job.error, job.scan_id], [JobState.FAILED, 'remote_failed', 'scan_2026_001']);
    assert.equal(dbStatus(job), 'FAILED');
    assert.equal(srv.getCount, 1);
  });

  test('MOCK-14 auth-error (GET 401): dừng ngay, không thử lại', async () => {
    await startServer({ getMode: 'auth_error' });
    const a = adapter();
    const job = await submit(a);
    await assert.rejects(a.wait(job), (e) => e instanceof AuthError && e.status === 401);
    assert.equal(job.error, 'auth_error_http_401');
    assert.equal(srv.getCount, 1);
    assert.equal(time.sleeps.length, 0);
    assert.equal(dbStatus(job), 'TECHNICAL_FAILED');
  });

  test('MOCK-14 auth-error (POST 401): PostRejected, server không lưu gì', async () => {
    await startServer({ postMode: 'auth_401' });
    const a = adapter();
    await assert.rejects(submit(a), (e) => e instanceof PostRejected && e.status === 401);
    assert.equal(srv.postCount, 0);
  });

  test('MOCK-13 429/503: tôn trọng Retry-After, backoff có chặn, vẫn ra kết quả, chỉ 1 POST', async () => {
    await startServer({ getMode: 'throttle', retryAfterS: 20, throttleCount: 2, pollsBeforeDone: 2 });
    const a = adapter();
    const job = await submit(a);
    const res = await a.wait(job);
    assert.deepEqual(Object.keys(res).sort(), ['sub_001', 'sub_014']);
    assert.deepEqual(time.sleeps.slice(0, 2), [20000, 10000]); // 429+Retry-After 20s; 503 backoff lần 2 = 10s
    assert.ok(time.sleeps.slice(2).every((ms) => ms >= 3000 && ms <= 5000));
    assert.equal(job.meta.poll_error_count, 0); // throttle không tính là lỗi liên tiếp
    assert.equal(srv.postCount, 1);
  });

  test('MOCK-13 throttle kéo dài: số lần thử lại bị chặn', async () => {
    await startServer({ getMode: 'throttle_always', retryAfterS: 1 });
    const a = adapter();
    const job = await submit(a);
    await assert.rejects(a.wait(job), (e) => e instanceof ScanTransportError && /throttle_retries_exhausted/.test(e.message));
    assert.deepEqual(time.sleeps, [5000, 10000, 20000, 40000, 60000]);
    assert.equal(srv.getCount, 6);
    assert.equal(job.state, JobState.FAILED);
  });

  test('MOCK-13 Retry-After vượt ngân sách: dừng ngay, không ngủ', async () => {
    await startServer({ getMode: 'throttle_always', retryAfterS: 99999 });
    const a = adapter();
    const job = await submit(a);
    await assert.rejects(a.wait(job), (e) => e instanceof ScanTimeout && e.reason === 'retry_after_exceeds_budget');
    assert.equal(time.sleeps.length, 0);
    assert.equal(job.state, JobState.TIMEOUT);
    assert.equal(dbStatus(job), 'TECHNICAL_FAILED');
  });

  test('MOCK-10 always-processing: hạn mặc định 15 phút', async () => {
    await startServer({ getMode: 'stuck' });
    const a = adapter();
    const job = await submit(a);
    await assert.rejects(a.wait(job), (e) => e instanceof ScanTimeout && e.reason === 'deadline_exceeded');
    assert.ok(time.now() > 900000 && time.now() <= 905000);
  });
});

describe('Lưu bền & restart (MOCK-11, 12, 16)', () => {
  test('MOCK-16 restart giữa polling: cùng scan_id, hạn poll giữ nguyên, không POST lại', async () => {
    await startServer({ pollsBeforeDone: 3 });
    const file = path.join(tmp, 'state.json');
    let calls = 0;
    const crashing = async (ms) => { calls += 1; if (calls === 2) throw new Crash('process killed'); await time.sleep(ms); };
    const a = adapter({ stateFile: file, sleep: crashing });
    const job = await submit(a);
    await assert.rejects(a.wait(job), Crash);
    const deadline = job.meta.poll_deadline_at;
    const b = adapter({ stateFile: file });
    const [restored] = b.loadJobs();
    assert.deepEqual([restored.state, restored.scan_id, restored.meta.poll_deadline_at], [JobState.PROCESSING, 'scan_2026_001', deadline]);
    const res = await b.wait(restored);
    assert.deepEqual(Object.keys(res).sort(), ['sub_001', 'sub_014']);
    assert.equal(restored.state, JobState.DONE);
    assert.equal(srv.postCount, 1);
    assert.ok(events.some((e) => e.event === 'poll_resumed'));
  });

  test('MOCK-11 process chết giữa lúc POST: nạp lại là POST_UNKNOWN, không tự gửi lại', async () => {
    await startServer({ postMode: 'hang_after_store' });
    const file = path.join(tmp, 'state.json');
    const snap = path.join(tmp, 'snapshot.json');
    const a = adapter({ stateFile: file, requestTimeoutMs: 800 });
    const pending = submit(a);
    await realDelay(150); // POST đang bay: ý định đã được ghi, kết quả chưa có
    fs.copyFileSync(file, snap); // ảnh chụp giống như file còn lại sau khi process bị kill
    await assert.rejects(pending, PostUnknown);
    const b = adapter({ stateFile: snap });
    const [restored] = b.loadJobs();
    assert.deepEqual([restored.state, restored.error], [JobState.POST_UNKNOWN, 'crash_during_post']);
    await assert.rejects(b.wait(restored), PostUnknown);
    assert.equal(srv.postCount, 1);
    assert.equal(dbStatus(restored), 'POST_UNKNOWN');
    await assert.rejects(b.resend(restored, { confirmNotReceived: true }), /payload không còn sau restart/);
    assert.equal(srv.postCount, 1);
  });

  test('MOCK-12 số lỗi GET liên tiếp được lưu bền qua restart', async () => {
    await startServer({ getMode: 'hang' });
    const file = path.join(tmp, 'state.json');
    const crashing = async () => { throw new Crash('process killed'); };
    const a = adapter({ stateFile: file, requestTimeoutMs: 150, sleep: crashing });
    const job = await submit(a);
    await assert.rejects(a.wait(job), Crash); // sau đúng 1 timeout
    const b = adapter({ stateFile: file, requestTimeoutMs: 150 });
    const [restored] = b.loadJobs();
    assert.equal(restored.meta.poll_error_count, 1);
    await assert.rejects(b.wait(restored), (e) => e instanceof ScanTimeout && e.reason === 'request_timeout');
    assert.equal(restored.meta.poll_error_count, 3); // 1 trước restart + 2 sau = 3 lần liên tiếp
    assert.equal(srv.getCount, 3);
    assert.equal(restored.scan_id, 'scan_2026_001'); // giữ ID
    assert.equal(dbStatus(restored), 'TECHNICAL_FAILED');
  });

  test('profile không khớp khi nạp lại bị chặn', async () => {
    await startServer();
    const file = path.join(tmp, 'state.json');
    await submit(adapter({ stateFile: file }));
    assert.throws(() => adapter({ stateFile: file, profileId: 'other-profile' }).loadJobs(), /profile không khớp/);
  });
});

describe('Ánh xạ sang scan_attempts (giả định A7)', () => {
  const ctx = { attemptId: 'att-1', scanBatchId: 'batch-1', providerEndpointId: 'similarity-mock-endpoint' };

  test('DONE: attempt_no=1, mốc thời gian ISO, trạng thái thuộc 6 giá trị DB', async () => {
    await startServer();
    const a = adapter();
    const job = await submit(a);
    await a.wait(job);
    const row = toAttemptRow(job, ctx);
    assert.deepEqual([row.status, row.attempt_no, row.remote_scan_id, row.source_mode, row.error_code], ['DONE', 1, 'scan_2026_001', 'MOCK', null]);
    for (const k of ['requested_at', 'poll_deadline_at', 'completed_at']) assert.match(row[k], /^\d{4}-\d\d-\d\dT/);
    assert.ok(DB_STATUSES.includes(row.status));
  });

  test('POST_UNKNOWN rồi resend có xác nhận: attempt_no=2, lịch sử ghi lại, mới có POST thứ hai', async () => {
    await startServer({ postMode: 'drop_after_store' });
    const a = adapter();
    let job;
    await assert.rejects(submit(a), (e) => { job = e.job; return e instanceof PostUnknown; });
    const unknown = toAttemptRow(job, ctx);
    assert.deepEqual([unknown.status, unknown.error_code, unknown.remote_scan_id, unknown.attempt_no], ['POST_UNKNOWN', 'connection_lost', null, 1]);
    assert.equal(srv.postCount, 1);
    srv.postMode = 'ok';
    await a.resend(job, { confirmNotReceived: true, evidence: 'nhóm 1.1 xác nhận chưa nhận (synthetic)' });
    const row = toAttemptRow(job, ctx);
    assert.deepEqual([row.status, row.attempt_no, row.recovery_json.recovery], ['PROCESSING', 2, 'OPERATOR_NOT_CREATED']);
    assert.equal(row.recovery_json.history[0].attempt_no, 1);
    assert.equal(srv.postCount, 2);
  });

  test('resolveUnknown có bằng chứng: ghi vào recovery_json, không POST lại', async () => {
    await startServer({ postMode: 'drop_after_store' });
    const a = adapter();
    let job;
    await assert.rejects(submit(a), (e) => { job = e.job; return true; });
    a.resolveUnknown(job, 'scan_2026_001', 'nhóm 1.1 báo scan_2026_001 đã tạo (synthetic)');
    const row = toAttemptRow(job, ctx);
    assert.deepEqual([row.status, row.recovery_json.recovery], ['PROCESSING', 'OPERATOR_SCAN_ID']);
    assert.match(row.recovery_json.evidence, /scan_2026_001/);
    srv.postMode = 'ok';
    const res = await a.wait(job);
    assert.equal(Object.keys(res).length, 2);
    assert.equal(srv.postCount, 1);
  });
});
