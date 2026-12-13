import { test } from 'node:test';
import assert from 'node:assert/strict';
import { studentSubmissionView, type SubmissionState } from '../../src/modules/submissions/submission.status.js';

const submission = { id: '11111111-1111-4111-8111-111111111111', assignment_id: '22222222-2222-4222-8222-222222222222', student_id: '33333333-3333-4333-8333-333333333333', upload_mode: 'SELF' as const, original_filename: 'main.py', accepted_at: new Date('2026-12-13T00:00:00Z'), source_code: 'PRIVATE_SOURCE' };
function state(): SubmissionState {
  return { submission, jobs: [{ stage: 'JUDGE', state: 'PENDING_DISPATCH', generation: 1 }, { stage: 'STATIC', state: 'PENDING_DISPATCH', generation: 1 }], evaluation: null,
    sandbox: { verdict: 'AC', passed_count: 1, total_count: 1, runtime_ms: 5, memory_kib: 100 }, code_metrics: { loc: 1, function_count: 0, max_loop_depth: 0 } };
}
test('Student status dùng generation mới nhất và không công bố evidence trước publish', () => {
  for (const [jobs, expected] of [
    [[{ stage: 'JUDGE', state: 'RUNNING', generation: 1 }], 'JUDGING'],
    [[{ stage: 'JUDGE', state: 'FAILED', generation: 1 }], 'PROCESSING_ERROR'],
    [[{ stage: 'JUDGE', state: 'FAILED', generation: 1 }, { stage: 'JUDGE', state: 'RUNNING', generation: 2 }], 'JUDGING'],
    [[{ stage: 'JUDGE', state: 'SUCCEEDED', generation: 1 }], 'WAITING_EVIDENCE'],
    [[{ stage: 'ASSESS', state: 'RUNNING', generation: 1 }], 'ASSESSING']
  ] as const) {
    const r = studentSubmissionView({ ...state(), jobs: [...jobs] }); assert.equal(r.processing_status, expected);
    assert.equal(r.result, null); assert.equal(r.sandbox, null); assert.equal(r.code_metrics, null);
    assert.doesNotMatch(JSON.stringify(r), /PRIVATE|source_code|jobs|generation/);
  }
});
test('PENDING_REVIEW vẫn ẩn kết quả; PUBLISHED chỉ trả điểm đã duyệt', () => {
  const record = state();
  record.evaluation = { publication_status: 'PENDING_REVIEW', final_score: '8.00', feedback_for_student: 'Synthetic feedback', published_at: new Date('2026-12-13T01:00:00Z'), adjusted: true, criterion_scores: [{ criterion_key: 'correctness', score: '9.00' }] };
  assert.equal(studentSubmissionView(record).result, null);
  record.evaluation.publication_status = 'PUBLISHED';
  const adjusted = studentSubmissionView(record); assert.equal(adjusted.processing_status, 'PUBLISHED'); assert.equal(adjusted.result?.final_score, '8.00'); assert.equal(adjusted.result?.criterion_scores, null); assert.equal(adjusted.sandbox?.verdict, 'AC');
  record.evaluation.adjusted = false; assert.deepEqual(studentSubmissionView(record).result?.criterion_scores, [{ criterion_key: 'correctness', score: '9.00' }]);
  record.evaluation.final_score = null; assert.throws(() => studentSubmissionView(record), /SERVICE_UNAVAILABLE/);
});
