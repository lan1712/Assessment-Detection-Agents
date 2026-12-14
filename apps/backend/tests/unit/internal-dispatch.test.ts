// Đối chiếu Job DTO (bảng jobs, TV2) -> identity gửi Judge/Static; canonical JSON khớp AI Harness. Không cần mạng hay dữ liệu riêng.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { DispatchRejected, canonicalJson, digest } from '../../src/integrations/shared/internal-http.js';
import { dispatchIdentity, dispatchKey, type JobRow } from '../../src/integrations/shared/job-dispatch.js';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const U4 = '44444444-4444-4444-8444-444444444444';
const base = (over: Partial<JobRow> = {}): JobRow => ({
  id: U1, job_key: `JUDGE:${U2}:gen1`, stage: 'JUDGE', submission_id: U2, scan_batch_id: null, state: 'RUNNING',
  generation: 1, fencing_token: 1n, execution_epoch: U4, ...over,
});
const rejects = (job: JobRow, code: string, stage: 'JUDGE' | 'STATIC' = 'JUDGE') =>
  assert.throws(() => dispatchIdentity(job, stage), (e) => e instanceof DispatchRejected && e.code === code);

describe('Job DTO -> identity Judge/Static (ck_jobs_1/2/3 và quy tắc epoch)', () => {
  test('job hợp lệ: fencing_token BigInt -> chuỗi số, execution_epoch -> deployment_epoch', () => {
    assert.deepEqual(dispatchIdentity(base(), 'JUDGE'), {
      job_id: U1, generation: 1, fencing_token: '1', submission_id: U2, deployment_epoch: U4,
    });
    assert.equal(dispatchIdentity(base({ fencing_token: 0n }), 'JUDGE').fencing_token, '0'); // PR #73 tạo job với token 0
    assert.equal(dispatchIdentity(base({ stage: 'STATIC' }), 'STATIC').generation, 1);
    assert.equal(dispatchIdentity(base({ fencing_token: (1n << 63n) - 1n }), 'JUDGE').fencing_token, '9223372036854775807');
  });

  test('execution_epoch NULL (cột nullable trong DB) -> reject dispatch, không gọi mạng', () => {
    rejects(base({ execution_epoch: null }), 'EXECUTION_EPOCH_MISSING');
    rejects(base({ execution_epoch: 'not-a-uuid' }), 'EXECUTION_EPOCH_MISSING');
    rejects(base({ stage: 'STATIC', execution_epoch: null }), 'EXECUTION_EPOCH_MISSING', 'STATIC');
  });

  test('generation chỉ 1..2 (DB hẹp hơn contract ≥ 1)', () => {
    for (const g of [0, 3, 1.5, -1]) rejects(base({ generation: g }), 'GENERATION_INVALID');
    assert.equal(dispatchIdentity(base({ generation: 2 }), 'JUDGE').generation, 2);
  });

  test('fencing_token: signed BigInt không âm; chuỗi phải toàn chữ số', () => {
    for (const t of [-1n, 1n << 63n, '1x', '-1', '', '1.0']) rejects(base({ fencing_token: t }), 'FENCING_TOKEN_INVALID');
    assert.equal(dispatchIdentity(base({ fencing_token: '007' }), 'JUDGE').fencing_token, '7');
  });

  test('JUDGE/STATIC cần submission_id và không có scan_batch_id; stage phải đúng', () => {
    rejects(base({ submission_id: null }), 'SUBJECT_INVALID');
    rejects(base({ scan_batch_id: U4 }), 'SUBJECT_INVALID');
    rejects(base({ submission_id: 'x' }), 'SUBJECT_INVALID');
    rejects(base({ stage: 'SIMILARITY', submission_id: null, scan_batch_id: U4 }), 'STAGE_MISMATCH');
    rejects(base({ stage: 'STATIC' }), 'STAGE_MISMATCH'); // dùng nhầm adapter Judge cho job STATIC
    rejects(base({ id: 'nope' }), 'JOB_ID_INVALID');
  });

  test('job_key cố định theo logical job; dispatch identity của Worker đổi theo generation (LLD-01: retry giữ job_key)', () => {
    const gen1 = base({ generation: 1 });
    const gen2 = { ...gen1, generation: 2 }; // retry: cùng hàng jobs, cùng job_key, generation mới
    assert.equal(gen1.job_key, gen2.job_key);
    assert.notEqual(dispatchKey(gen1), dispatchKey(gen2));
    assert.equal(dispatchKey(gen2), `${U1}:g2`);
  });
});

describe('canonical JSON / SHA-256 khớp AI Harness (runtime.digest)', () => {
  const samples: unknown[] = [
    { b: 1, a: [1, 2, { z: 'x', y: null }], c: true },
    { text: 'tiếng Việt: Đ ă ơ — “quote” \n\t\u0001 \u2028 \\ "', n: 0, neg: -7 },
    [], {}, 'plain', { nested: { k2: 'v', k1: ['😀', 'é'] } },
  ];

  test('digest ổn định và nhạy với thứ tự khóa/giá trị', () => {
    assert.equal(digest({ a: 1, b: 2 }), digest({ b: 2, a: 1 }));
    assert.notEqual(digest({ a: 1 }), digest({ a: 2 }));
    assert.equal(canonicalJson({ b: [1, { d: 1, c: 2 }], a: 'x' }), '{"a":"x","b":[1,{"c":2,"d":1}]}');
    assert.throws(() => canonicalJson({ x: 1.5 }), /số nguyên an toàn/);
  });

  const py = process.env.AI_HARNESS_PYTHON;
  test('kiểm chéo với runtime.digest() của Python trên mẫu có Unicode/escape', { skip: !py && 'đặt AI_HARNESS_PYTHON (python có fastapi) để chạy' }, () => {
    const root = path.resolve(process.cwd(), '../..');
    const code = "import json,sys; sys.path.insert(0,'.'); from src.assessment.runtime import digest; print(json.dumps([digest(v) for v in json.loads(sys.stdin.read())]))";
    const r = spawnSync(py as string, ['-c', code], { cwd: path.join(root, 'services/ai-harness'), input: JSON.stringify(samples), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), samples.map(digest));
  });
});
