import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app.js';
import type { AuthUser } from '../../src/modules/auth/auth.js';
import type { AssignmentRepository, AssignmentSummary, AssignmentTestCase, RubricCriterion } from '../../src/modules/assignments/assignment.types.js';

test('Assignment MVP HTTP — repository mock synthetic, không phải DB integration', async t => {
  const lecturer: AuthUser = { id: randomUUID(), role: 'LECTURER', is_active: true, username: 'synthetic_lecturer', password_hash: 'unused', display_name: 'Synthetic', student_code: null };
  const student: AuthUser = { ...lecturer, id: randomUUID(), role: 'STUDENT', username: 'synthetic_student' };
  const config = { jwtSecret: 'synthetic-secret-for-mvp-tests-only-49', joinCodeSecret: 'synthetic-join-secret-for-mvp-tests-49', jwtIssuer: 'tests', jwtAudience: 'tests', revocations: { async isRevoked() { return false; }, async revoke() {} } };
  const row: AssignmentSummary = { id: randomUUID(), title: 'Synthetic', language: 'python', status: 'DRAFT', deadline_at: new Date('2099-01-01T00:00:00Z') };
  let cases: AssignmentTestCase[] = [], criteria: RubricCriterion[] = [], storedHash = '', joined = false, unavailable = false;
  const repository: AssignmentRepository = {
    async createDraft() { throw Error('unused'); }, async listVisible() { return { rows: [], total: 0 }; }, async findVisibleById() { return null; },
    async updateDraft(_id: string, _actor: unknown, input: object) { Object.assign(row, input); return row; },
    async replaceTests(_id, _actor, input) { cases = input; return input; },
    async replaceRubric(_id, _actor, input) { criteria = input; return input; },
    async open(_id: string, _actor: unknown, hash: string) { if (unavailable) throw Error('PRIVATE-DB-DETAIL'); storedHash = hash; row.status = 'OPEN'; return row; },
    async join(hash: string) { if (hash !== storedHash) return null; const created = !joined; joined = true; return { assignment: row, membership_created: created }; }
  };
  const users = { async findByUsername() { return null; }, async findById(id: string) { return [lecturer, student].find(u => u.id === id) ?? null; } };
  const app = createApp(users, config, repository);
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api/v1/assignments`;
  const auth = (user = lecturer as typeof lecturer | typeof student) => 'Bearer ' + jwt.sign({}, config.jwtSecret, { subject: user.id, issuer: config.jwtIssuer, audience: config.jwtAudience, expiresIn: 3600 });
  const request = (path: string, method: string, body?: unknown, user = lecturer as typeof lecturer | typeof student) => fetch(base + path, { method, headers: { Authorization: auth(user), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const validTests = [{ input_text: '1\r\n', expected_output: '2\n', is_public: true }, { input_text: 'SECRET_SYNTHETIC', expected_output: '4', is_public: false }];
  const validRubric = [{ criterion_key: 'correctness', label: 'Đúng', description: 'Dữ liệu giả', max_score: '7.50' }, { criterion_key: 'style', label: 'Trình bày', description: '', max_score: '2.50' }];
  const path = '/' + row.id;
  let joinCode = '';
  try {
    await t.test('PATCH DRAFT giữ field khác và trả summary', async () => {
      const r = await request(path, 'PATCH', { title: 'Đề mới' }); assert.equal(r.status, 200); const b = await r.json(); assert.equal(b.data.title, 'Đề mới'); assert.equal(b.data.language, 'python'); assert.equal(b.data.deadline_at, '2099-01-01T00:00:00.000Z');
    });
    await t.test('PUT test thay toàn bộ và giữ byte nội dung/thứ tự', async () => {
      const r = await request(path + '/test-cases', 'PUT', { test_cases: validTests }); assert.equal(r.status, 200); assert.deepEqual((await r.json()).data.test_cases, validTests); assert.deepEqual(cases, validTests);
    });
    await t.test('PUT rubric trả decimal string chuẩn hai số', async () => {
      const r = await request(path + '/rubric', 'PUT', { criteria: validRubric }); assert.equal(r.status, 200); assert.deepEqual((await r.json()).data.criteria, validRubric); assert.deepEqual(criteria, validRubric);
    });
    for (const criterion_key of ['style', 'Correctness', 'CORRECTNESS']) {
      await t.test(`Rubric tổng 10 thiếu key chính xác correctness bị từ chối: ${criterion_key}`, async () => {
        const before = structuredClone(criteria);
        const r = await request(path + '/rubric', 'PUT', { criteria: [{ ...validRubric[0], criterion_key, max_score: '10.00' }] });
        assert.equal(r.status, 422);
        assert.equal((await r.json()).error.code, 'INVALID_RUBRIC');
        assert.deepEqual(criteria, before, 'Rubric không hợp lệ không được ghi đè dữ liệu cũ');
      });
    }
    for (const body of [{}, { title: ' ' }, { owner: lecturer.id }, { status: 'OPEN' }, { language: 'js' }, { deadline_at: '2026-02-30T00:00:00Z' }, { template_code: 1 }]) {
      await t.test('PATCH malformed/privilege fields bị chặn', async () => { const r = await request(path, 'PATCH', body); assert.ok([400, 422].includes(r.status)); });
    }
    for (const body of [{ test_cases: [{}] }, { test_cases: [{ ...validTests[0], is_public: 'true' }] }, { test_cases: validTests, extra: 1 }, { test_cases: 'bad' }]) {
      await t.test('Test case malformed bị chặn', async () => { assert.ok([400, 422].includes((await request(path + '/test-cases', 'PUT', body)).status)); });
    }
    for (const input of [[{ ...validRubric[0], max_score: 10 }], [{ ...validRubric[0], max_score: '7.501' }], [{ ...validRubric[0], max_score: '0' }], [{ ...validRubric[0], max_score: '9' }], [validRubric[0], validRubric[0]], Array.from({ length: 11 }, (_, n) => ({ ...validRubric[0], criterion_key: 'c' + n, max_score: '1' }))]) {
      await t.test('Rubric sai decimal/tổng/key trùng/count bị chặn', async () => { assert.equal((await request(path + '/rubric', 'PUT', { criteria: input })).status, 422); });
    }
    await t.test('Rubric key phân biệt hoa/thường như cột utf8mb4_bin', async () => {
      const r = await request(path + '/rubric', 'PUT', { criteria: [{ ...validRubric[0], max_score: '5.00' }, { ...validRubric[1], criterion_key: 'a' }, { ...validRubric[1], criterion_key: 'A' }] }); assert.equal(r.status, 200);
    });
    await t.test('Chặn role và thiếu token trên các mutation', async () => {
      for (const [suffix, method, body] of [[path, 'PATCH', {}], [path + '/test-cases', 'PUT', {}], [path + '/rubric', 'PUT', {}], [path + '/open', 'POST', undefined]] as const) {
        assert.equal((await request(suffix, method, body, student)).status, 403);
        assert.equal((await fetch(base + suffix, { method })).status, 401);
      }
      assert.equal((await request('/join', 'POST', { join_code: 'ABCDEFGH' })).status, 403);
    });
    await t.test('Open bỏ dữ liệu client thừa, không trả mã khi DB lỗi', async () => {
      assert.equal((await request(path + '/open', 'POST', { status: 'OPEN' })).status, 400);
      unavailable = true; const r = await request(path + '/open', 'POST'); assert.equal(r.status, 503); const raw = await r.text(); assert.equal(raw.includes('PRIVATE-DB-DETAIL'), false); assert.equal(raw.includes('join_code'), false); unavailable = false;
    });
    await t.test('Open sinh mã 8 ký tự, repository chỉ nhận hash', async () => {
      const r = await request(path + '/open', 'POST'); assert.equal(r.status, 200); const b = await r.json(); joinCode = b.data.join_code; assert.match(joinCode, /^[A-Z0-9]{8}$/); assert.match(storedHash, /^[a-f0-9]{64}$/); assert.equal(b.data.assignment.status, 'OPEN'); assert.equal(JSON.stringify(b).includes(storedHash), false);
    });
    await t.test('Join route trước /:id; lặp lại không tạo member trùng', async () => {
      for (const created of [true, false]) { const r = await request('/join', 'POST', { join_code: joinCode }, student); assert.equal(r.status, 200); const b = await r.json(); assert.equal(b.data.membership_created, created); assert.equal(b.data.assignment.id, row.id); }
    });
    await t.test('Mã sai/malformed đều INVALID_JOIN_CODE không dò metadata', async () => {
      for (const join_code of ['wrong', 'ZZZZZZZZ', 12, null]) { const r = await request('/join', 'POST', { join_code }, student); assert.equal(r.status, 400); assert.equal((await r.json()).error.code, 'INVALID_JOIN_CODE'); }
    });
    await t.test('Giới hạn join trả429 và Retry-After', async () => {
      let response: Response | undefined; for (let n = 0; n < 25; n++) { response = await request('/join', 'POST', { join_code: 'ZZZZZZZZ' }, student); if (response.status === 429) break; }
      assert.equal(response?.status, 429); assert.ok(response?.headers.get('retry-after'));
    });
  } finally { await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); }
});
