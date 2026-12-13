import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app.js';
import { SubmissionAdmissionError, type SubmissionRepository } from '../../src/modules/submissions/submission.service.js';

test('Submission HTTP with synthetic users and mock persistence', async t => {
  const student = { id: randomUUID(), username: 'test', role: 'STUDENT' as const, is_active: true,
    display_name: 'Test', password_hash: 'unused', student_code: 'test' };
  const other = { ...student, id: randomUUID() };
  const lecturer = { ...student, id: randomUUID(), role: 'LECTURER' as const };
  const users = { findByUsername: async () => null,
    findById: async (id: string) => [student, other, lecturer].find(u => u.id === id) ?? null };
  const config = { jwtSecret: randomUUID(), jwtIssuer: 'test', jwtAudience: 'test',
    revocations: { async isRevoked() { return false; }, async revoke() {} } };
  const assignment = randomUUID();
  const row = { id: randomUUID(), assignment_id: assignment, student_id: student.id, upload_mode: 'SELF' as const,
    original_filename: 'main.py', accepted_at: new Date(), source_code: 'PRIVATE', job_key: 'PRIVATE' };
  let calls = 0;
  let mode = 'normal';
  const repo: SubmissionRepository = {
    async findMemberLanguage(id, actor) { return actor === student.id && id === assignment ? 'python' : null; },
    async acceptSelf(input) {
      calls++;
      if (mode === 'unknown') throw new SubmissionAdmissionError('COMMIT_UNKNOWN');
      if (mode === 'offline') throw new Error('PRIVATE');
      if (calls > 1) throw new SubmissionAdmissionError('DUPLICATE_SUBMISSION');
      assert.equal(input.source_code, '# tiếng Việt\r\n');
      assert.equal(input.student_id, student.id);
      return row;
    },
    async findSelf(id, actor) {
      return calls && id === assignment && actor === student.id ? row : null;
    }
  };
  const server = createApp(users, config, undefined, repo).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = 'http://127.0.0.1:' + address.port + '/api/v1/assignments/' + assignment + '/submissions';
  const auth = (user: string = student.id) => ({ Authorization: 'Bearer ' + jwt.sign({}, config.jwtSecret,
    { subject: user, issuer: 'test', audience: 'test', expiresIn: 3600 }) });
  const post = (body: BodyInit, headers: HeadersInit = auth()) => fetch(url, { method: 'POST', body, headers });
  const get = (actor?: string) => fetch(url + '/me', { headers: auth(actor) });
  const file = (name = 'main.py', content = '# tiếng Việt\r\n') => {
    const parts = new FormData();
    parts.set('file', new Blob([content]), name);
    return parts;
  };
  async function error(response: Response, status: number, code: string) {
    assert.equal(response.status, status);
    const body = await response.json();
    assert.equal(body.error.code, code);
    assert.equal(body.request_id, response.headers.get('x-request-id'));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.doesNotMatch(JSON.stringify(body), /PRIVATE/);
  }
  await t.test('authorization before parsing, member-only read and write', async () => {
    await error(await post('bad', {}), 401, 'TOKEN_INVALID');
    await error(await post('bad', auth(lecturer.id)), 403, 'ACCESS_DENIED');
    await error(await post(file(), auth(other.id)), 404, 'ASSIGNMENT_NOT_FOUND');
    await error(await get(), 404, 'SUBMISSION_NOT_FOUND');
    await error(await get(lecturer.id), 403, 'ACCESS_DENIED');
    await error(await fetch(url.replace(assignment, 'bad') + '/me', { headers: auth() }), 400, 'INVALID_REQUEST');
  });
  await t.test('reject invalid multipart, extra fields, duplicates, oversized file and body', async () => {
    await error(await post('bad'), 415, 'UNSUPPORTED_MEDIA_TYPE');
    await error(await post('bad', { ...auth(), 'Content-Type': 'multipart/form-data' }), 400, 'INVALID_REQUEST');
    const encoded = '--test\r\nContent-Disposition: form-data; name="file"; filename="main.py"\r\n' +
      'Content-Transfer-Encoding: base64\r\n\r\nI3Rlc3Q=\r\n--test--\r\n';
    await error(await post(encoded, { ...auth(), 'Content-Type': 'multipart/form-data; boundary=test' }), 400, 'INVALID_REQUEST');
    await error(await post(file('main.py', '\ufefftest')), 400, 'INVALID_SOURCE_CONTENT');
    await error(await post(file('main.cpp')), 400, 'INVALID_FILE_TYPE');
    await error(await post(file('../main.py')), 400, 'INVALID_FILE_TYPE');
    const extra = file();
    extra.append('student_id', other.id);
    await error(await post(extra), 400, 'INVALID_REQUEST');
    const two = file();
    two.append('file', new Blob(['# two']), 'two.py');
    await error(await post(two), 400, 'INVALID_REQUEST');
    await error(await post(file('main.py', 'x'.repeat(262145))), 413, 'FILE_TOO_LARGE');
    await error(await post(file('main.py', 'x'.repeat(300000))), 413, 'REQUEST_TOO_LARGE');
    assert.equal(calls, 0);
  });
  await t.test('201 and GET expose only receipt, never overwrite', async () => {
    const response = await post(file());
    assert.equal(response.status, 201);
    const receipt = { id: row.id, assignment_id: assignment, student_id: student.id, upload_mode: 'SELF',
      original_filename: 'main.py', accepted_at: row.accepted_at.toISOString(), status: 'ACCEPTED' };
    assert.deepEqual(await response.json(), { success: true, data: receipt });
    assert.deepEqual(await (await get()).json(), { success: true, data: receipt });
    await error(await get(other.id), 404, 'SUBMISSION_NOT_FOUND');
    await error(await fetch(url + '/me?student_id=' + student.id, { headers: auth(other.id) }), 400, 'INVALID_REQUEST');
    await error(await post(file()), 409, 'DUPLICATE_SUBMISSION');
  });
  await t.test('no replay and no private errors', async () => {
    mode = 'unknown';
    await error(await post(file()), 503, 'COMMIT_UNKNOWN');
    mode = 'offline';
    await error(await post(file()), 503, 'SERVICE_UNAVAILABLE');
    assert.equal(calls, 4);
  });
});
