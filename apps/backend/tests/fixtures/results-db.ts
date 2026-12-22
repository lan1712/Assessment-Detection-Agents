// Dữ liệu do test tự tạo, synthetic/MOCK; không gọi Worker/AI hoặc chạy source.
import { randomUUID, createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
export async function resultScenario(db: PrismaClient, ownerId: string, studentId: string, promptId: string, options: { risk?: 'low' | 'high'; research?: boolean } = {}) {
  const now = new Date(), aid = randomUUID(), sid = randomUUID(), companionId = randomUUID(), companionSubmissionId = randomUUID();
  const source = '# SYNTHETIC_SOURCE_ONLY\r\n', sourceHash = sha(source);
  await db.users.create({ data: { id: companionId, username: companionId, password_hash: 'unused-synthetic', display_name: 'Synthetic comparison', role: 'STUDENT', student_code: companionId, is_active: true, created_at: now } });
  await db.assignments.create({ data: { id: aid, lecturer_id: ownerId, title: 'Synthetic gradebook', statement: 'Synthetic only', language: 'python', template_code: '', deadline_at: now, status: 'CLOSED', opened_at: now, closed_at: now, close_reason: 'MANUAL', created_at: now, updated_at: now } });
  await db.assignmentMembers.createMany({ data: [studentId, companionId].map(id => ({ id: randomUUID(), assignment_id: aid, student_id: id, added_by: ownerId, join_method: 'LECTURER', joined_at: now })) });
  await db.submissions.createMany({ data: [{ id: sid, student: studentId, source }, { id: companionSubmissionId, student: companionId, source: '# synthetic companion' }].map(x => ({ id: x.id, assignment_id: aid, student_id: x.student, uploaded_by: x.student, upload_mode: 'SELF', original_filename: 'main.py', language: 'python', source_code: x.source, source_sha256: sha(x.source), byte_size: Buffer.byteLength(x.source), accepted_at: now })) });
  const rubricId = randomUUID(), correctnessId = randomUUID(), styleId = randomUUID();
  await db.rubrics.create({ data: { id: rubricId, assignment_id: aid, version: 1, total_max: '10.00', created_at: now } });
  await db.rubricCriteria.createMany({ data: [{ id: correctnessId, criterion_key: 'correctness', label: 'Đúng', max_score: '7.00', ordinal: 1 }, { id: styleId, criterion_key: 'style', label: 'Trình bày', max_score: '3.00', ordinal: 2 }].map(x => ({ ...x, rubric_id: rubricId, description: 'Synthetic rubric' })) });
  const publicTest = randomUUID(), hiddenTest = randomUUID();
  await db.testCases.createMany({ data: [{ id: publicTest, ordinal: 1, is_public: true }, { id: hiddenTest, ordinal: 2, is_public: false }].map(x => ({ ...x, assignment_id: aid, input_text: x.is_public ? 'public' : 'PRIVATE_HIDDEN_INPUT', expected_output: 'PRIVATE_EXPECTED_OUTPUT', created_at: now })) });
  const sandboxId = randomUUID(), metricsId = randomUUID();
  await db.sandboxResults.create({ data: { id: sandboxId, submission_id: sid, source_sha256: sourceHash, verdict: 'AC', passed_count: 2, total_count: 2, runtime_ms: 5n, memory_kib: 64n, compile_diagnostic: 'PRIVATE_COMPILE_DIAGNOSTIC', limits_json: { synthetic: true }, judge_version: 'synthetic', test_set_hash: sha('synthetic tests'), completed_at: now, correctness_score: '7.00', passed_weight: '2.00', total_weight: '2.00' } });
  await db.codeMetrics.create({ data: { id: metricsId, submission_id: sid, source_sha256: sourceHash, analysis_version: 'synthetic', parse_status: 'OK', loc: 1, function_count: 0, max_loop_depth: 0, style_issues: [], diagnostics: ['PRIVATE_STATIC_DIAGNOSTIC'], completed_at: now, style_issues_truncated: false, diagnostics_truncated: false, analysis_metadata: { synthetic: true } } });
  const batchId = randomUUID(), memberId = randomUUID(), attemptId = randomUUID(), similarityId = randomUUID(), profile = { mode: 'MOCK', synthetic: true };
  await db.scanBatches.create({ data: { id: batchId, assignment_id: aid, snapshot_hash: sha('synthetic batch ' + aid), member_count: 2, created_at: now, provider_profile_json: profile, provider_profile_sha256: sha(JSON.stringify(profile)) } });
  await db.scanMembers.createMany({ data: [{ id: memberId, scan_batch_id: batchId, submission_id: sid, source_sha256: sourceHash }, { id: randomUUID(), scan_batch_id: batchId, submission_id: companionSubmissionId, source_sha256: sha('# synthetic companion') }] });
  await db.scanAttempts.create({ data: { id: attemptId, scan_batch_id: batchId, attempt_no: 1, source_mode: 'MOCK', status: 'DONE', requested_at: now, poll_deadline_at: now, completed_at: now, provider_endpoint_id: 'synthetic-local-only', recovery_json: {} } });
  await db.scanBatches.update({ where: { id: batchId }, data: { selected_attempt_id: attemptId } });
  const high = options.risk !== 'low';
  await db.similarityResults.create({ data: { id: similarityId, scan_attempt_id: attemptId, scan_member_id: memberId, max_similarity: high ? '90.00' : '0.00', risk_level: high ? 'high' : 'low', matched_submission_id: high ? companionSubmissionId : null, matched_lines: high ? [{ from_line: 1, to_line: 1 }] : [], ai_explanation: 'Synthetic similarity', report_url: 'http://127.0.0.1:8099/synthetic-report', raw_result: { private_marker: 'PRIVATE_RAW_SIMILARITY' }, received_at: now } });
  const jobId = randomUUID(), snapshot = { synthetic: true, submission_id: sid, source_sha256: sourceHash }, hash = sha(JSON.stringify(snapshot));
  await db.jobs.create({ data: { id: jobId, job_key: 'ASSESS:synthetic:' + sid, stage: 'ASSESS', submission_id: sid, state: 'SUCCEEDED', generation: 1, attempts_used: 1, retry_budget: 3, fencing_token: 1n, execution_epoch: randomUUID(), attempt_log: [], input_snapshot_json: snapshot, input_snapshot_sha256: hash, budget_limit_json: {}, budget_usage_json: {}, budget_reserved_json: {}, repair_rounds_used: 0, run_deadline_at: now, recovery_json: {}, created_at: now, updated_at: now } });
  const eid = randomUUID();
  await db.evaluations.create({ data: { id: eid, run_key: 'synthetic:' + eid, evaluation_type: options.research ? 'RESEARCH' : 'OFFICIAL', submission_id: sid, official_submission_id: options.research ? null : sid, assessment_job_id: options.research ? null : jobId,
    ...(options.research ? { experiment_method: 'A' as const, sample_id: 'synthetic', replicate_no: 1, research_input: { synthetic: true } } : { sandbox_result_id: sandboxId, code_metrics_id: metricsId, similarity_result_id: similarityId, rubric_id: rubricId }),
    prompt_version_id: promptId, evidence_hash: hash, provider: 'MOCK', model_id: 'synthetic-no-llm', model_config: { synthetic: true }, ai_score: '8.50', feedback_for_student: 'Synthetic feedback', plagiarism_flag: high, validation_meta: { synthetic: true }, publication_status: options.research ? 'UNPUBLISHED' : 'PENDING_REVIEW', validated_at: now } });
  if (!options.research) {
    await db.criterionScores.createMany({ data: [{ criterion_key: 'correctness', rubric_criterion_id: correctnessId, score: '7.00', scoring_source: 'DETERMINISTIC' as const }, { criterion_key: 'style', rubric_criterion_id: styleId, score: '1.50', scoring_source: 'AI' as const }].map(x => ({ ...x, id: randomUUID(), evaluation_id: eid, reasoning: 'Synthetic reasoning', evidence_refs: [] })) });
    await db.vivaQuestions.create({ data: { id: randomUUID(), evaluation_id: eid, ordinal: 1, question: 'Giải thích code synthetic?', expected_answer: 'PRIVATE_VIVA_ANSWER', evidence_lines: [{ from_line: 1, to_line: 1 }], question_type: 'CODE_UNDERSTANDING' } });
  }
  return { aid, sid, eid, rubricId, jobId, batchId, attemptId, similarityId, sandboxId, metricsId, source };
}
