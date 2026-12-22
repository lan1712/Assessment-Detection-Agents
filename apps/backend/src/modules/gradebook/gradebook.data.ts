import { Prisma } from '@prisma/client';
import type { GradebookRow, LineRange, EvidenceRef, JobSummary } from './gradebook.types.js';

export const resultSelect = {
  id: true, assignment_id: true, student_id: true, upload_mode: true, original_filename: true, accepted_at: true,
  source_sha256: true, assessment_blocker_json: true,
  rel_student_id: { select: { student_code: true, display_name: true } },
  back_sandbox_results_submission_id: { select: { id: true, submission_id: true, source_sha256: true, verdict: true, passed_count: true, total_count: true, runtime_ms: true, memory_kib: true } },
  back_code_metrics_submission_id: { select: { id: true, submission_id: true, source_sha256: true, parse_status: true, loc: true, function_count: true, max_loop_depth: true } },
  back_jobs_submission_id: { select: { id: true, stage: true, state: true, last_error_code: true, generation: true }, orderBy: [{ stage: 'asc' }, { generation: 'desc' }] },
  back_scan_members_submission_id: { select: {
    source_sha256: true,
    rel_scan_batch_id: { select: { id: true, assignment_id: true, selected_attempt_id: true, provider_profile_sha256: true } },
    back_similarity_results_scan_member_id: { select: {
      id: true, scan_attempt_id: true, risk_level: true, max_similarity: true, report_url: true, matched_lines: true, ai_explanation: true,
      rel_scan_attempt_id: { select: { source_mode: true, status: true, scan_batch_id: true } }
    } }
  } },
  back_evaluations_official_submission_id: { select: {
    id: true, evaluation_type: true, official_submission_id: true, submission_id: true, sandbox_result_id: true, code_metrics_id: true, similarity_result_id: true,
    evidence_hash: true, publication_status: true, ai_score: true, final_score: true, published_at: true,
    rel_rubric_id: { select: { id: true, assignment_id: true, total_max: true } },
    rel_assessment_job_id: { select: { id: true, stage: true, state: true, submission_id: true, input_snapshot_sha256: true } },
    back_review_events_evaluation_id: { select: { id: true } }
  } }
} as const satisfies Prisma.SubmissionsSelect;
export type ResultRecord = Prisma.SubmissionsGetPayload<{ select: typeof resultSelect }>;
export function clip(value: string, maximum: number) { return [...value].slice(0, maximum).join(''); }
export function safeInteger(value: bigint | null) {
  if (value === null) return null;
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Invalid result integer');
  return Number(value);
}
export function selectedSimilarity(row: ResultRecord) {
  const member = row.back_scan_members_submission_id, batch = member?.rel_scan_batch_id;
  if (!member || member.source_sha256 !== row.source_sha256 || batch?.assignment_id !== row.assignment_id) return null;
  return member.back_similarity_results_scan_member_id.find(s => s.scan_attempt_id === batch.selected_attempt_id && s.rel_scan_attempt_id.status === 'DONE' && s.rel_scan_attempt_id.scan_batch_id === batch.id) ?? null;
}
export function officialEvaluation(row: ResultRecord) {
  const evaluation = row.back_evaluations_official_submission_id;
  return evaluation?.evaluation_type === 'OFFICIAL' ? evaluation : null;
}
export function assessmentBound(row: ResultRecord): boolean {
  const e = officialEvaluation(row), sandbox = row.back_sandbox_results_submission_id, metrics = row.back_code_metrics_submission_id, similarity = selectedSimilarity(row);
  return !!(e && e.submission_id === row.id && e.official_submission_id === row.id
    && sandbox && sandbox.source_sha256 === row.source_sha256 && e.sandbox_result_id === sandbox.id
    && metrics && metrics.source_sha256 === row.source_sha256 && e.code_metrics_id === metrics.id
    && similarity && e.similarity_result_id === similarity.id
    && e.rel_rubric_id?.assignment_id === row.assignment_id && e.rel_rubric_id.total_max.equals(10)
    && e.rel_assessment_job_id?.stage === 'ASSESS' && e.rel_assessment_job_id.state === 'SUCCEEDED'
    && e.rel_assessment_job_id.submission_id === row.id && e.rel_assessment_job_id.input_snapshot_sha256 === e.evidence_hash);
}
export function recordSummary(row: ResultRecord): GradebookRow {
  const e = officialEvaluation(row), sim = selectedSimilarity(row), sandbox = row.back_sandbox_results_submission_id;
  if (e && (!assessmentBound(row) || (e.publication_status === 'PUBLISHED' && !e.back_review_events_evaluation_id))) throw new Error('Invalid assessment binding');
  const batch = row.back_scan_members_submission_id?.rel_scan_batch_id;
  const blocker = row.assessment_blocker_json;
  const rawCode = blocker && typeof blocker === 'object' && !Array.isArray(blocker) ? blocker.code : undefined;
  const code = typeof rawCode === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(rawCode) ? rawCode : 'ASSESSMENT_BLOCKED';
  return {
    submission: { id: row.id, assignment_id: row.assignment_id, student_id: row.student_id, upload_mode: row.upload_mode, original_filename: row.original_filename, accepted_at: row.accepted_at.toISOString() },
    sandbox: sandbox ? { verdict: sandbox.verdict, passed_count: sandbox.passed_count, total_count: sandbox.total_count, runtime_ms: safeInteger(sandbox.runtime_ms), memory_kib: safeInteger(sandbox.memory_kib) } : null,
    risk_level: sim?.risk_level ?? null, ai_score: e?.ai_score.toFixed(2) ?? null, final_score: e?.final_score?.toFixed(2) ?? null, publication_status: e?.publication_status ?? 'UNPUBLISHED',
    student_code: row.rel_student_id.student_code ?? '', display_name: row.rel_student_id.display_name,
    provenance: sim && batch ? { source_mode: sim.rel_scan_attempt_id.source_mode, selected_attempt_id: sim.scan_attempt_id, provider_profile_sha256: batch.provider_profile_sha256 } : null,
    assessment_blocker: blocker === null ? null : { code, can_recheck: false }
  };
}
export function lineRanges(value: Prisma.JsonValue): LineRange[] {
  if (!Array.isArray(value)) throw new Error('Invalid line ranges');
  return value.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || typeof item.from_line !== 'number' || typeof item.to_line !== 'number'
        || !Number.isSafeInteger(item.from_line) || !Number.isSafeInteger(item.to_line) || item.from_line < 1 || item.to_line < item.from_line) throw new Error('Invalid line ranges');
    return { from_line: item.from_line, to_line: item.to_line };
  });
}
export function evidenceRefs(value: Prisma.JsonValue): EvidenceRef[] {
  if (!Array.isArray(value) || value.length > 10) throw new Error('Invalid evidence references');
  const result: EvidenceRef[] = [];
  for (const item of value) {
    // Worker stores evidence groups. Keep the group name, never invent line or test IDs.
    if (typeof item === 'string') {
      switch (item) {
        case 'sandbox': result.push({ kind: 'SANDBOX_TEST', reference: item }); break;
        case 'static': result.push({ kind: 'STATIC_METRIC', reference: item }); break;
        case 'source': result.push({ kind: 'SOURCE_LINE', reference: item }); break;
        case 'similarity': result.push({ kind: 'SIMILARITY_LINE', reference: item }); break;
        // Prompt context has no public EvidenceRef kind.
        case 'problem':
        case 'rubric': break;
        default: throw new Error('Invalid evidence references');
      }
      continue;
    }
    if (!item || typeof item !== 'object' || Array.isArray(item) || typeof item.kind !== 'string' || !['SOURCE_LINE', 'SANDBOX_TEST', 'STATIC_METRIC', 'SIMILARITY_LINE'].includes(item.kind)
        || typeof item.reference !== 'string' || [...item.reference].length > 128) throw new Error('Invalid evidence references');
    result.push({ kind: item.kind, reference: item.reference });
  }
  return result;
}
export function jobSummary(job: ResultRecord['back_jobs_submission_id'][number]): JobSummary {
  const code = job.last_error_code;
  return { id: job.id, stage: job.stage, state: job.state, generation: job.generation,
    last_error_code: code === null ? null : /^[A-Z][A-Z0-9_]{0,63}$/.test(code) ? code : 'PROCESSING_ERROR',
    can_retry: false, retry_block_reason: 'RETRY_POLICY_PENDING' };
}
