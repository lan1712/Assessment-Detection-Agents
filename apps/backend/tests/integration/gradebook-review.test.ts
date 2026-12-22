import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app.js';
import type { AuthUser } from '../../src/modules/auth/auth.js';
import type { GradebookRepository, GradebookRow } from '../../src/modules/gradebook/gradebook.types.js';
import type { ReviewRepository } from '../../src/modules/reviews/review.types.js';

test('Gradebook/Review HTTP — repository mock synthetic, không chứng minh DB transaction', async t => {
  const owner: AuthUser = { id: randomUUID(), username: 'synthetic_owner', display_name: 'Synthetic', password_hash: 'unused', role: 'LECTURER', student_code: null, is_active: true };
  const other: AuthUser = { ...owner, id: randomUUID() };
  const student: AuthUser = { ...owner, id: randomUUID(), role: 'STUDENT', student_code: 'SYNTHETIC' };
  const assignmentId = randomUUID(), submissionId = randomUUID(), evaluationId = randomUUID();
  const config = { jwtSecret: 'synthetic-gradebook-secret-0123456789', jwtIssuer: 'tests', jwtAudience: 'tests', revocations: { async isRevoked() { return false; }, async revoke() {} } };
  const receipt = { id: submissionId, assignment_id: assignmentId, student_id: student.id, upload_mode: 'SELF', original_filename: 'main.py', accepted_at: '2026-12-15T00:00:00.000Z' };
  const summary: GradebookRow = { submission: receipt, sandbox: null, risk_level: 'high', ai_score: '8.50', final_score: null, publication_status: 'PENDING_REVIEW', student_code: 'SYNTHETIC', display_name: 'Synthetic', provenance: null, assessment_blocker: null };
  let reads = 0, writes = 0, unavailable = false;
  const gradebook: GradebookRepository = {
    async list(aid: string, actor: { id: string }, page: number, limit: number) { reads++; if (unavailable) throw Error('PRIVATE_DB'); return aid === assignmentId && actor.id === owner.id ? { rows: [summary], total: 1 } : null; },
    async detail(aid: string, sid: string, actor: { id: string }) { reads++; return aid === assignmentId && sid === submissionId && actor.id === owner.id ? { submission: receipt, jobs: [], sandbox: null, similarity: null, evaluation: null, student_code: 'SYNTHETIC', display_name: 'Synthetic', provenance: null, assessment_blocker: null, code_metrics: null } : null; },
    async source(aid: string, sid: string, actor: { id: string }) { return aid === assignmentId && sid === submissionId && [owner.id, student.id].includes(actor.id) ? { submission_id: sid, source_code: '# synthetic\r\n', original_filename: 'main.py', language: 'python' } : null; }
  };
  const reviews: ReviewRepository = { async publish(aid, sid, actor, input) {
    writes++; if (unavailable) throw Error('PRIVATE_DB');
    if (aid !== assignmentId || sid !== submissionId || actor.id !== owner.id) return { ok: false, code: 'SUBMISSION_NOT_FOUND' };
    if (input.evaluation_id !== evaluationId) return { ok: false, code: 'REVIEW_CONFLICT' };
    return { ok: true, data: { evaluation_id: evaluationId, ai_score: '8.50', final_score: input.decision === 'KEEP' ? '8.50' : input.final_score, publication_status: 'PUBLISHED', published_at: '2026-12-15T01:00:00.000Z' } };
  } };
  const users = { async findByUsername() { return null; }, async findById(id: string) { return [owner, other, student].find(u => u.id === id) ?? null; } };
  const app = createApp(users, config, undefined, undefined, { gradebook, reviews });
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api/v1/assignments`, root = '/' + assignmentId, detail = root + '/submissions/' + submissionId;
  const token = (user: AuthUser) => jwt.sign({}, config.jwtSecret, { subject: user.id, issuer: 'tests', audience: 'tests', expiresIn: 3600 });
  const request = (path: string, method = 'GET', body?: unknown, user: AuthUser | null = owner) => fetch(base + path, { method, headers: { ...(user ? { Authorization: 'Bearer ' + token(user) } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  async function error(r: Response, status: number, code: string) { assert.equal(r.status, status); const b = await r.json(); assert.equal(b.error.code, code); assert.equal(b.request_id, r.headers.get('x-request-id')); assert.equal(r.headers.get('cache-control'), 'no-store'); assert.equal(JSON.stringify(b).includes('PRIVATE_DB'), false); }
  const keep = { evaluation_id: evaluationId, viva_confirmed: true, decision: 'KEEP' };
  try {
    await t.test('Owner lấy gradebook đúng pagination và không tự publish high-risk', async () => {
      const r = await request(root + '/gradebook?page=1&limit=20'); assert.equal(r.status, 200); const b = await r.json(); assert.equal(b.data[0].publication_status, 'PENDING_REVIEW'); assert.deepEqual(b.pagination, { page: 1, limit: 20, total: 1, total_pages: 1 }); assert.equal(writes, 0);
    });
    await t.test('Lecturer detail và source; Student chỉ đọc source của mình', async () => {
      assert.equal((await request(detail)).status, 200); const r = await request(detail + '/source', 'GET', undefined, student); assert.equal(r.status, 200); assert.equal((await r.json()).data.source_code, '# synthetic\r\n');
      await error(await request(detail + '/source', 'GET', undefined, other), 404, 'SUBMISSION_NOT_FOUND');
    });
    await t.test('Thiếu token/sai role/ngoài owner không đọc hoặc review', async () => {
      for (const [path, method, body] of [[root + '/gradebook', 'GET', undefined], [detail, 'GET', undefined], [detail + '/review', 'POST', keep]] as const) {
        await error(await request(path, method, body, null), 401, 'TOKEN_INVALID');
        await error(await request(path, method, body, student), 403, 'ACCESS_DENIED');
      }
      await error(await request(root + '/gradebook', 'GET', undefined, other), 404, 'ASSIGNMENT_NOT_FOUND');
      await error(await request(detail, 'GET', undefined, other), 404, 'SUBMISSION_NOT_FOUND');
      await error(await request(detail + '/review', 'POST', keep, other), 404, 'SUBMISSION_NOT_FOUND');
    });
    await t.test('Pagination/UUID/query sai bị từ chối trước repository', async () => {
      const before = reads; for (const path of [root + '/gradebook?page=0', root + '/gradebook?limit=101', root + '/gradebook?student_id=x', '/bad/gradebook', root + '/submissions/bad']) await error(await request(path), 400, 'INVALID_REQUEST'); assert.equal(reads, before);
    });
    await t.test('KEEP giữ điểm AI, ADJUST chuẩn hóa decimal string', async () => {
      const r = await request(detail + '/review', 'POST', keep); assert.equal(r.status, 200); assert.equal((await r.json()).data.final_score, '8.50');
      const adjusted = await request(detail + '/review', 'POST', { ...keep, decision: 'ADJUST', final_score: '7', reason: ' Sau vấn đáp ' }); assert.equal(adjusted.status, 200); assert.equal((await adjusted.json()).data.final_score, '7.00');
    });
    for (const body of [{ ...keep, viva_confirmed: false }, { ...keep, final_score: '8' }, { ...keep, reason: 'x' }, { ...keep, decision: 'PUBLISH' }, { ...keep, decision: { toString: null } }, { ...keep, extra: 1 }, { ...keep, decision: 'ADJUST', final_score: '7', reason: ' ' }, { ...keep, decision: 'ADJUST', final_score: 7, reason: 'Synthetic' }, { ...keep, decision: 'ADJUST', final_score: '7.001', reason: 'Synthetic' }]) {
      await t.test('Review input không hợp lệ không gọi repository', async () => { const before = writes; assert.ok([400, 422].includes((await request(detail + '/review', 'POST', body)).status)); assert.equal(writes, before); });
    }
    await t.test('Stale evaluation 409; DB failure503 không lộ chi tiết', async () => {
      await error(await request(detail + '/review', 'POST', { ...keep, evaluation_id: randomUUID() }), 409, 'REVIEW_CONFLICT'); unavailable = true;
      await error(await request(root + '/gradebook'), 503, 'SERVICE_UNAVAILABLE'); await error(await request(detail + '/review', 'POST', keep), 503, 'SERVICE_UNAVAILABLE');
    });
  } finally { await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); }
});
