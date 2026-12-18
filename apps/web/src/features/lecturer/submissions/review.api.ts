import { apiRequest } from '../../../shared/api/client.ts'
import { submissionUrl } from '../../../shared/api/source.ts'
import type { Sandbox } from '../gradebook/gradebook.api.ts'
import type { JobRow } from '../lecturer.types.ts'

export type LineRange = { from_line: number; to_line: number }
export type Similarity = {
  risk_level: string
  max_similarity: string
  report_url: string | null
  matched_lines: LineRange[]
  ai_explanation: string | null
}
export type Evaluation = {
  evaluation_id: string
  ai_score: string | null
  final_score: string | null
  publication_status: string
  feedback_for_student: string
  criterion_scores: { criterion_key: string; score: string; max_score: string; reasoning: string }[]
  viva_questions: { question: string; expected_answer: string; evidence_lines: LineRange[] }[]
  review_event: { decision: string; reason: string | null; reviewed_at: string } | null
}
export type ReviewDetail = {
  submission: { id: string; assignment_id: string; original_filename: string }
  student_code: string
  display_name: string
  sandbox: Sandbox | null
  code_metrics?: { parse_status: string; loc: number | null; function_count: number | null; max_loop_depth: number | null } | null
  similarity: Similarity | null
  evaluation: Evaluation | null
  jobs: (Omit<JobRow, 'updated'> & { generation: number; retry_block_reason: string | null })[]
  assessment_blocker: { code: string } | null
  provenance: { source_mode: string } | null
}

type Decision = {
  evaluation_id: string
  viva_confirmed: boolean
  decision: 'KEEP' | 'ADJUST'
  final_score?: string
  reason?: string
}
type Receipt = { evaluation_id: string; publication_status: string; final_score: string }
type Response<T> = { success: boolean; data: T }

export async function getReview(token: string, assignment: string, submission: string, signal?: AbortSignal) {
  const result = await apiRequest<Response<ReviewDetail>>(submissionUrl(assignment, submission), { token, signal })
  if (!result?.success || result.data?.submission?.id !== submission || result.data.submission.assignment_id !== assignment) {
    throw new Error('Unexpected submission in review response.')
  }
  return result.data
}

export function validScore(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[0-9](?:\.\d{1,2})?|10(?:\.0{1,2})?)$/.test(value)
}

export async function publishReview(token: string, assignment: string, submission: string, input: Decision) {
  if (!input.viva_confirmed) throw new Error('Confirm Viva before publishing.')
  const body: Decision = { evaluation_id: input.evaluation_id, decision: input.decision, viva_confirmed: true }
  if (input.decision === 'ADJUST') {
    if (!validScore(input.final_score)) {
      throw new Error('Enter a score from 0 to 10 with at most two decimal places.')
    }
    if (!input.reason?.trim() || [...input.reason].length > 1000) throw new Error('Enter a reason of up to 1000 characters.')
    body.final_score = input.final_score
    body.reason = input.reason.trim()
  }
  const result = await apiRequest<Response<Receipt>>(submissionUrl(assignment, submission) + '/review', {
    method: 'POST', token, body,
  })
  if (!result?.success || result.data?.publication_status !== 'PUBLISHED' || result.data.evaluation_id !== input.evaluation_id) {
    throw new Error('Publication could not be confirmed.')
  }
  return result.data
}
