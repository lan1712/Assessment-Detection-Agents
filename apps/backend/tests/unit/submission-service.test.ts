import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSubmissionService, SubmissionAdmissionError, type SubmissionAdmissionRepository } from '../../src/modules/submissions/submission.service.js';

const assignmentId = '11111111-1111-4111-8111-111111111111';
const studentId = '22222222-2222-4222-8222-222222222222';
const student = { id: studentId, role: 'STUDENT' } as const;
const parts = [{ fieldName: 'file', filename: 'main.py', bytes: Buffer.from('print(1)\r\n') }];
const limits = { maxFileBytes: 256 * 1024 };
function fakeRepository() {
  let accepted: Parameters<SubmissionAdmissionRepository['acceptSelf']>[0] | null = null;
  let eligible = true;
  let member = true;
  let attempts = 0;
  const repo: SubmissionAdmissionRepository = {
    async findMemberLanguage(id, actor) { return member && id === assignmentId && actor === studentId ? 'python' : null; },
    async acceptSelf(input) {
      attempts++;
      if (!member) throw new SubmissionAdmissionError('ASSIGNMENT_NOT_FOUND');
      if (!eligible) throw new SubmissionAdmissionError('DEADLINE_EXCEEDED');
      if (accepted) throw new SubmissionAdmissionError('DUPLICATE_SUBMISSION');
      accepted = input;
      return { id: '33333333-3333-4333-8333-333333333333', assignment_id: input.assignment_id, student_id: input.student_id, upload_mode: 'SELF', original_filename: input.original_filename, accepted_at: new Date('2026-12-13T00:00:00Z') };
    }
  };
  return { repo, get accepted() { return accepted; }, get attempts() { return attempts; }, expire() { eligible = false; }, removeMember() { member = false; } };
}

test('passes exact validated source and authenticated student to the admission port; returns only public metadata', async () => {
  const f = fakeRepository();
  const service = createSubmissionService(f.repo, limits);
  const result = await service.submit(assignmentId, student, parts);
  assert.deepEqual(result, { id: '33333333-3333-4333-8333-333333333333', assignment_id: assignmentId, student_id: studentId, upload_mode: 'SELF', original_filename: 'main.py', accepted_at: '2026-12-13T00:00:00.000Z' });
  assert.equal(f.accepted?.source_code, 'print(1)\r\n');
  assert.equal(f.accepted?.student_id, studentId);
  assert.match(f.accepted!.source_sha256, /^[0-9a-f]{64}$/);
});
test('bad source, wrong role, malformed ID and nonmember never call the write port', async () => {
  const f = fakeRepository();
  const service = createSubmissionService(f.repo, limits);
  await assert.rejects(service.submit(assignmentId, student, [{ ...parts[0]!, bytes: Buffer.alloc(0) }]), /INVALID_SOURCE_CONTENT/);
  await assert.rejects(service.submit(assignmentId, { ...student, role: 'LECTURER' }, parts), /ACCESS_DENIED/);
  await assert.rejects(service.submit('not-a-uuid', student, parts), /INVALID_REQUEST/);
  f.removeMember();
  await assert.rejects(service.submit(assignmentId, student, parts), /ASSIGNMENT_NOT_FOUND/);
  assert.equal(f.attempts, 0);
});
test('preserves transactional conflict and duplicate decisions from the repository without retry', async () => {
  const f = fakeRepository();
  const service = createSubmissionService(f.repo, limits);
  f.expire();
  await assert.rejects(service.submit(assignmentId, student, parts), /DEADLINE_EXCEEDED/);
  assert.equal(f.attempts, 1);
  const fresh = fakeRepository();
  const s = createSubmissionService(fresh.repo, limits);
  await s.submit(assignmentId, student, parts);
  await assert.rejects(s.submit(assignmentId, student, parts), /DUPLICATE_SUBMISSION/);
  assert.equal(fresh.attempts, 2);
  assert.equal(fresh.accepted?.source_code, 'print(1)\r\n');
});
test('unknown commit is not retried or disguised as a rejection', async () => {
  const f = fakeRepository();
  f.repo.acceptSelf = async () => { throw new SubmissionAdmissionError('COMMIT_UNKNOWN'); };
  await assert.rejects(createSubmissionService(f.repo, limits).submit(assignmentId, student, parts), /COMMIT_UNKNOWN/);
});
