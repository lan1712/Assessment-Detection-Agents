import { isRetryReason, isJobBlocker } from './jobMessages.ts'
import { ApiError } from '../errors.ts'
import { languages, unpublishedStatuses } from './types.ts'
import type { DeliveryJob, GradebookRow, JobPage, Published, ReviewResult } from './types.ts'

export function invalid(): never {
  throw new ApiError('Unexpected server response.', 502, 'INVALID_RESPONSE')
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
}

function isScore(value: number) {
  return Number.isFinite(value) && value >= 0 && value <= 10 && Number(value.toFixed(2)) === value
}

export function publishedResult(data: Published): Published {
  const { final_score, ai_feedback, teacher_feedback } = data
  if (!isScore(final_score) || typeof ai_feedback !== 'string' || !ai_feedback.trim() ||
      (teacher_feedback !== undefined && typeof teacher_feedback !== 'string')) invalid()
  return { status: 'PUBLISHED', final_score, ai_feedback,
    ...(teacher_feedback === undefined ? {} : { teacher_feedback }) }
}

export function reviewResult(data: ReviewResult): ReviewResult {
  if (data?.status === 'REVOKED') return { status: 'REVOKED' }
  return data?.status === 'PUBLISHED' ? publishedResult(data) : invalid()
}

function gradebookRow(row: GradebookRow): GradebookRow {
  if (!isUuid(row?.submission_id) || !isUuid(row.student_id) || typeof row.student_code !== 'string' ||
      !languages.includes(row.language) || !Number.isInteger(row.revision) || row.revision < 0 ||
      typeof row.held !== 'boolean' || (row.can_regrade !== undefined && typeof row.can_regrade !== 'boolean') ||
      (row.gemini_qa_viva !== undefined && typeof row.gemini_qa_viva !== 'boolean')) return invalid()
  const excerpt = row.viva_source_excerpt
  if (excerpt !== undefined && (!excerpt || !Number.isInteger(excerpt.from_line) ||
      !Number.isInteger(excerpt.to_line) || excerpt.from_line < 1 || excerpt.to_line < excerpt.from_line)) return invalid()
  const { submission_id, student_id, student_code, language, revision, held, status, proposed_score,
    final_score, risk, reason, max_similarity, blocker_code, publication_method } = row
  if ((proposed_score !== undefined && !isScore(proposed_score)) ||
      (risk != null && !['low', 'medium', 'high'].includes(risk)) ||
      (reason !== undefined && !['NO_PEER', 'PROVIDER_ERROR'].includes(reason)) ||
      (reason === 'NO_PEER' && (risk !== null || max_similarity !== undefined)) ||
      (max_similarity !== undefined && (!Number.isFinite(max_similarity) || max_similarity < 0 || max_similarity > 100)) ||
      (blocker_code !== undefined && !isJobBlocker(blocker_code)) ||
      (publication_method !== undefined && !['AUTO', 'KEEP', 'ADJUST', 'REVOKE'].includes(publication_method))) return invalid()

  const common = { submission_id, student_id, student_code, language, revision, held,
    ...(row.can_regrade !== undefined && { can_regrade: row.can_regrade }),
    ...(row.gemini_qa_viva === true && { gemini_qa_viva: true }),
    ...(excerpt && { viva_source_excerpt: { from_line: excerpt.from_line, to_line: excerpt.to_line } }),
    ...(proposed_score !== undefined && { proposed_score }),
    ...(max_similarity !== undefined && { max_similarity }),
    ...(publication_method !== undefined && { publication_method }) }
  if (status === 'WAITING_DEADLINE') {
    if (held || risk !== 'low' || final_score !== undefined || blocker_code !== undefined || reason !== undefined)
      return invalid()
    return { ...common, status, held: false, risk: 'low' }
  }
  const details = { ...common, ...(risk !== undefined && { risk }),
    ...(reason !== undefined && { reason }), ...(blocker_code !== undefined && { blocker_code }) }
  if (status === 'PUBLISHED') {
    if (final_score !== undefined && !isScore(final_score)) return invalid()
    return { ...details, status, ...(final_score !== undefined && { final_score }) }
  }
  // A revoked publication returns to PENDING_REVIEW. Never retain its previous score.
  return unpublishedStatuses.includes(status) ? { ...details, status } : invalid()
}

export function gradebookRows(rows: GradebookRow[]): GradebookRow[] {
  return Array.isArray(rows) ? rows.map(gradebookRow) : invalid()
}

function publicJob(job: DeliveryJob): DeliveryJob {
  if (!isUuid(job?.job_id)) return invalid()
  const { job_id, stage, submission_id, language, generation, attempts, max_attempts,
    state, recovery_action, blocker_code, reason_code, next_retry_at } = job
  if (!['cpp', 'python'].includes(language) || !Number.isInteger(generation) || generation < 1 ||
      !Number.isInteger(attempts) || attempts < 0 || !Number.isInteger(max_attempts) || max_attempts < 1 ||
      !['JUDGE', 'STATIC', 'SIMILARITY', 'ASSESS', 'VIVA'].includes(stage) ||
      (stage === 'SIMILARITY' ? submission_id !== undefined : !isUuid(submission_id))) return invalid()
  const target = stage === 'SIMILARITY' ? { stage } : { stage, submission_id }
  const common = { job_id, language, generation, attempts, max_attempts, ...target }
  if (recovery_action === 'NONE' && ['QUEUED', 'RUNNING', 'SUCCEEDED'].includes(state))
    return { ...common, state, recovery_action }
  if (recovery_action === 'AUTO_RETRY' && state === 'QUEUED' && isRetryReason(reason_code) &&
      typeof next_retry_at === 'string' && Number.isFinite(Date.parse(next_retry_at)))
    return { ...common, state, recovery_action, reason_code, next_retry_at }
  if (recovery_action === 'CONTACT_SUPPORT' && (state === 'FAILED' || state === 'BLOCKED') &&
      isJobBlocker(blocker_code)) return { ...common, state, recovery_action, blocker_code }
  return invalid()
}

export function jobPage(page: JobPage): JobPage {
  if (!Array.isArray(page?.items) || page.items.length > 100) return invalid()
  const { next_cursor } = page
  if (next_cursor === undefined) return { items: page.items.map(publicJob) }
  if (typeof next_cursor !== 'string' || !next_cursor.length || next_cursor.length > 512) return invalid()
  return { items: page.items.map(publicJob), next_cursor }
}
