import { ApiError } from '../../../shared/api/errors.ts'
import { listAssignments } from '../assignments/assignment.api.ts'
import { checkedSubmission } from '../submissions/submission.api.ts'
import type { StudentAssignmentRubricCriterion } from '../assignments/assignment.types.ts'
import type { StudentAssignmentSummary } from '../assignments/assignment.types.ts'
import type { StudentSubmissionView } from '../submissions/submission.types.ts'

export type StudentResultRow<TAssignment extends { id: string } = StudentAssignmentSummary> = {
  assignment: TAssignment
  submission: StudentSubmissionView | null
  submissionError: string | null
  rubric: StudentAssignmentRubricCriterion[] | null
  rubricError: string | null
}

export async function loadResultsPage(token: string, page: number, signal: AbortSignal, userId?: string) {
  let { assignments, pagination } = await listAssignments(token, page, 8, signal)
  const available = Math.max(1, pagination.total_pages)
  if (page > available) {
    signal.throwIfAborted()
    page = available
    const last = await listAssignments(token, page, 8, signal)
    assignments = last.assignments
    pagination = last.pagination
  }
  signal.throwIfAborted()
  const rows = await loadStudentResultRows(assignments, item => checkedSubmission(token, item.id, signal, userId), signal)
  return { rows, pagination, page }
}

export async function loadStudentResultRows<TAssignment extends { id: string }>(
  assignments: TAssignment[],
  getSubmission: (assignment: TAssignment) => Promise<StudentSubmissionView | null>,
  signal?: AbortSignal,
): Promise<StudentResultRow<TAssignment>[]> {
  let stopped = false
  async function load(assignment: TAssignment): Promise<StudentResultRow<TAssignment>> {
    let submission: StudentSubmissionView | null
    try {
      submission = await getSubmission(assignment)
      if (submission?.submission.assignment_id && submission.submission.assignment_id !== assignment.id) {
        throw new Error('Unexpected assignment in submission response.')
      }
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 429 || cause.status === 401 || cause.code === 'REFRESH_UNAVAILABLE')) {
        stopped = true
        throw cause
      }
      return {
        assignment,
        submission: null,
        submissionError: errorMessage(cause, 'Could not load submission status.'),
        rubric: null,
        rubricError: null,
      }
    }

    return { assignment, submission, submissionError: null, rubric: null, rubricError: null }
  }
  const rows: StudentResultRow<TAssignment>[] = []
  let cursor = 0
  async function worker() {
    while (!stopped && cursor < assignments.length) {
      signal?.throwIfAborted?.()
      const index = cursor++
      rows[index] = await load(assignments[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, assignments.length) }, worker))
  return rows
}

export function buildCriterionBreakdown(
  scores: NonNullable<StudentSubmissionView['result']>['criterion_scores'],
  rubric: StudentAssignmentRubricCriterion[],
): { label: string; score: string; maxScore: string | null }[] | null {
  if (scores === null) return null
  const criteriaByKey = new Map(rubric.map(item => [item.criterion_key, item]))
  return scores.map((item, index) => {
    const criterion = criteriaByKey.get(item.criterion_key)
    return {
      label: criterion?.label || `Criterion ${index + 1}`,
      score: item.score,
      maxScore: criterion?.max_score ?? null,
    }
  })
}

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback
}
