import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { PrismaClient, type Prisma } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app.js';
import { gradebookRepository } from '../../src/modules/gradebook/gradebook.repository.js';
import { reviewRepository } from '../../src/modules/reviews/review.repository.js';
import { createReviewService } from '../../src/modules/reviews/review.service.js';
import { submissionRepository } from '../../src/modules/submissions/submission.repository.js';
import { resultScenario } from '../fixtures/results-db.js';

test('Gradebook Review Publish — MySQL disposable, synthetic evidence/AI only', async t => {
  const url = new URL(process.env.RESULTS_TEST_URL ?? '');
  assert.ok(process.env.APP_PROFILE === 'synthetic' && url.protocol === 'mysql:' && url.hostname === '127.0.0.1' && /^\/gradebook_test_[a-f0-9]{12}$/.test(url.pathname) && url.port && !['3306', '3307', '3308'].includes(url.port) && !url.search);
  const db = new PrismaClient({ datasources: { db: { url: url.href } } }); t.after(() => db.$disconnect()); assert.equal(await db.users.count(), 0);
  const now = new Date();
  async function actor(role: 'STUDENT' | 'LECTURER') { const id = randomUUID(); return db.users.create({ data: { id, username: id, password_hash: 'unused-synthetic', display_name: 'Synthetic results', student_code: role === 'STUDENT' ? id : null, role, is_active: true, created_at: now } }); }
  const owner = await actor('LECTURER'), other = await actor('LECTURER'), student = await actor('STUDENT'), outsider = await actor('STUDENT');
  const promptId = randomUUID(); await db.promptVersions.create({ data: { id: promptId, version_label: 'synthetic', content_hash: createHash('sha256').update('synthetic prompt').digest('hex'), git_ref: 'synthetic-only', prompt_content: 'PRIVATE_PROMPT', created_at: now } });
  const high = await resultScenario(db, owner.id, student.id, promptId), low = await resultScenario(db, owner.id, student.id, promptId, { risk: 'low' }), research = await resultScenario(db, owner.id, student.id, promptId, { research: true });
  const gradebook = gradebookRepository(db), reviews = reviewRepository(db);
  const config = { jwtSecret: randomUUID(), jwtIssuer: 'tests', jwtAudience: 'tests', revocations: { async isRevoked() { return false; }, async revoke() {} } }; // Auth revocation mock; DB thật.
  const server = createApp({ async findByUsername() { return null; }, findById: id => db.users.findUnique({ where: { id } }) }, config, undefined, submissionRepository(db, { capacity: 100, epoch: randomUUID() }), { gradebook, reviews }).listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r)); t.after(() => { server.closeAllConnections(); server.close(); }); const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api/v1/assignments`;
  const auth = (user = owner) => jwt.sign({}, config.jwtSecret, { subject: user.id, issuer: 'tests', audience: 'tests', expiresIn: 3600 });
  async function request(path: string, method = 'GET', body?: unknown, user = owner) { const r = await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + auth(user), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json() }; }
  const detail = (f = high) => '/' + f.aid + '/submissions/' + f.sid;
  const keep = (f = high) => ({ evaluation_id: f.eid, viva_confirmed: true as const, decision: 'KEEP' as const });
  const adjust = (f = high) => ({ evaluation_id: f.eid, viva_confirmed: true as const, decision: 'ADJUST' as const, final_score: '7.00', reason: 'Synthetic viva adjustment' });
  await t.test('Gradebook phân trang, chỉ summary/OFFICIAL, high-risk không tự publish', async () => {
    const r = await request('/' + high.aid + '/gradebook?limit=1'); assert.equal(r.status, 200); assert.equal(r.body.pagination.total, 2); assert.equal(r.body.data.length, 1);
    const full = await request('/' + high.aid + '/gradebook'); const row = full.body.data.find((x: { submission: { id: string } }) => x.submission.id === high.sid); assert.equal(row.risk_level, 'high'); assert.equal(row.publication_status, 'PENDING_REVIEW'); assert.equal(row.ai_score, '8.50'); assert.equal(row.final_score, null);
    assert.doesNotMatch(JSON.stringify(full.body), /source_code|PRIVATE_|expected_answer|prompt_content|model_config/); assert.equal(await db.reviewEvents.count(), 0);
    const rr = await request('/' + research.aid + '/gradebook'); const researchRow = rr.body.data.find((x: { submission: { id: string } }) => x.submission.id === research.sid); assert.equal(researchRow.ai_score, null); assert.equal(researchRow.publication_status, 'UNPUBLISHED');
  });
  await t.test('Owner thấy detail/Viva, Student không xem Lecturer data hoặc source người khác', async () => {
    const r = await request(detail()); assert.equal(r.status, 200); assert.equal(r.body.data.evaluation.viva_questions[0].expected_answer, 'PRIVATE_VIVA_ANSWER'); assert.equal(r.body.data.similarity.risk_level, 'high'); assert.doesNotMatch(JSON.stringify(r.body), /PRIVATE_PROMPT|PRIVATE_COMPILE|PRIVATE_STATIC|PRIVATE_RAW_SIMILARITY|source_code/);
    for (const path of ['/' + high.aid + '/gradebook', detail()]) { assert.equal((await request(path, 'GET', undefined, student)).status, 403); assert.equal((await request(path, 'GET', undefined, other)).status, 404); }
    assert.equal((await request(detail() + '/source', 'GET', undefined, student)).body.data.source_code, high.source);
    assert.equal((await request(detail() + '/source', 'GET', undefined, outsider)).status, 404);
    assert.equal((await request('/' + low.aid + '/submissions/' + high.sid, 'GET')).status, 404);
  });
  await t.test('Student /me trước publish chỉ trạng thái, high-risk không lộ điểm/evidence/đáp án', async () => {
    const r = await request('/' + high.aid + '/submissions/me', 'GET', undefined, student); assert.equal(r.status, 200); assert.equal(r.body.data.processing_status, 'PENDING_REVIEW'); assert.equal(r.body.data.result, null); assert.equal(r.body.data.sandbox, null); assert.equal(r.body.data.code_metrics, null); assert.doesNotMatch(JSON.stringify(r.body), /PRIVATE_|ai_score|reasoning|risk_level|viva_questions/);
    assert.equal((await request(detail() + '/review', 'POST', { ...adjust(), viva_confirmed: false })).status, 400); assert.equal((await db.evaluations.findUniqueOrThrow({ where: { id: high.eid } })).publication_status, 'PENDING_REVIEW');
  });
  await t.test('ADJUST ghi audit và publish atomic, AI/criteria bất biến; Student chỉ nhận điểm cuối', async () => {
    assert.equal((await request(detail() + '/review', 'POST', adjust(), student)).status, 403); assert.equal((await request(detail() + '/review', 'POST', adjust(), other)).status, 404);
    const before = await db.criterionScores.findMany({ where: { evaluation_id: high.eid }, orderBy: { criterion_key: 'asc' } });
    const r = await request(detail() + '/review', 'POST', adjust()); assert.equal(r.status, 200); assert.equal(r.body.data.ai_score, '8.50'); assert.equal(r.body.data.final_score, '7.00'); assert.equal(r.body.data.publication_status, 'PUBLISHED');
    const audit = await db.reviewEvents.findUniqueOrThrow({ where: { evaluation_id: high.eid } }), evaluation = await db.evaluations.findUniqueOrThrow({ where: { id: high.eid } }); assert.equal(audit.reviewed_by, owner.id); assert.equal(audit.reviewed_at.getTime(), evaluation.published_at!.getTime()); assert.equal(evaluation.ai_score.toFixed(2), '8.50'); assert.deepEqual(await db.criterionScores.findMany({ where: { evaluation_id: high.eid }, orderBy: { criterion_key: 'asc' } }), before);
    const view = await request('/' + high.aid + '/submissions/me', 'GET', undefined, student); assert.equal(view.body.data.processing_status, 'PUBLISHED'); assert.equal(view.body.data.result.final_score, '7.00'); assert.equal(view.body.data.result.criterion_scores, null); assert.equal(view.body.data.sandbox.verdict, 'AC'); assert.doesNotMatch(JSON.stringify(view.body), /PRIVATE_|ai_score|viva|similarity|reasoning|source_code/);
  });
  await t.test('Replay cùng payload thành công, khác payload/evaluation conflict; không tạo thêm audit', async () => {
    assert.equal((await request(detail() + '/review', 'POST', adjust())).status, 200);
    assert.equal((await request(detail() + '/review', 'POST', { ...adjust(), final_score: '6.00' })).status, 409);
    assert.equal((await request(detail() + '/review', 'POST', { ...adjust(), evaluation_id: low.eid })).status, 409);
    assert.equal(await db.reviewEvents.count({ where: { evaluation_id: high.eid } }), 1);
  });
  await t.test('KEEP giữ AI score và công bố breakdown đúng policy', async () => {
    const r = await request(detail(low) + '/review', 'POST', keep(low)); assert.equal(r.status, 200); assert.equal(r.body.data.final_score, '8.50'); const view = await request('/' + low.aid + '/submissions/me', 'GET', undefined, student); assert.equal(view.body.data.result.criterion_scores.length, 2); assert.equal(view.body.data.result.final_score, '8.50');
  });
  await t.test('Concurrent KEEP/ADJUST chỉ một quyết định thắng, không ghi đè', async () => {
    const f = await resultScenario(db, owner.id, student.id, promptId); const r = await Promise.all([request(detail(f) + '/review', 'POST', keep(f)), request(detail(f) + '/review', 'POST', adjust(f))]); assert.deepEqual(r.map(x => x.status).sort(), [200, 409]); assert.equal(await db.reviewEvents.count({ where: { evaluation_id: f.eid } }), 1);
  });
  await t.test('Lỗi sau ghi audit rollback cả review và publish', async () => {
    const f = await resultScenario(db, owner.id, student.id, promptId);
    const broken = db.$extends({ query: { reviewEvents: { async create({ args, query }) { await query(args); throw Error('Synthetic review failure'); } } } });
    const r = await createReviewService(reviewRepository(broken as unknown as PrismaClient)).publish(f.aid, f.sid, owner, keep(f)); assert.equal(r.ok, false); if (!r.ok) assert.equal(r.code, 'SERVICE_UNAVAILABLE'); assert.equal(await db.reviewEvents.count({ where: { evaluation_id: f.eid } }), 0); assert.equal((await db.evaluations.findUniqueOrThrow({ where: { id: f.eid } })).publication_status, 'PENDING_REVIEW');
  });
  await t.test('Commit unknown đối soát đúng audit, không retry write', async () => {
    for (const committed of [true, false]) {
      const f = await resultScenario(db, owner.id, student.id, promptId); let calls = 0;
      const uncertain = new Proxy(db, { get(target, key) { if (key !== '$transaction') return Reflect.get(target, key); return async (write: (tx: Prisma.TransactionClient) => Promise<unknown>) => { calls++; await db.$transaction(async tx => { await write(tx); if (!committed) throw Error('Synthetic rollback before commit'); }); throw Error('Synthetic disconnect after commit'); }; } });
      const r = await reviewRepository(uncertain).publish(f.aid, f.sid, owner, keep(f)); assert.equal(r.ok, committed); if (!r.ok) assert.equal(r.code, 'COMMIT_UNKNOWN'); assert.equal(calls, 1); assert.equal(await db.reviewEvents.count({ where: { evaluation_id: f.eid } }), committed ? 1 : 0);
    }
  });
  await t.test('Không publish RESEARCH hoặc evidence thuộc attempt cũ', async () => {
    assert.equal((await request(detail(research) + '/review', 'POST', keep(research))).status, 409);
    const f = await resultScenario(db, owner.id, student.id, promptId); await db.scanBatches.update({ where: { id: f.batchId }, data: { selected_attempt_id: null } });
    const r = await request(detail(f) + '/review', 'POST', keep(f)); assert.equal(r.status, 409); assert.equal(r.body.error.code, 'REVIEW_REQUIRED'); assert.equal((await request(detail(f))).status, 503); assert.equal(await db.reviewEvents.count({ where: { evaluation_id: f.eid } }), 0);
  });
  await t.test('PUBLISHED không audit không được lộ qua Student hoặc Gradebook', async () => {
    const f = await resultScenario(db, owner.id, student.id, promptId); await db.evaluations.update({ where: { id: f.eid }, data: { publication_status: 'PUBLISHED', final_score: '8.50', published_at: now } }); assert.equal((await request('/' + f.aid + '/submissions/me', 'GET', undefined, student)).status, 503); assert.equal((await request('/' + f.aid + '/gradebook')).status, 503);
  });
});
