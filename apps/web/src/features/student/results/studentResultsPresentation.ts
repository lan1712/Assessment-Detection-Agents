import { listAssignments } from '../assignments/assignment.api.ts'
import { getMySubmission } from '../submissions/submission.api.ts'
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

export async function loadResultsPage(token: string, page: number, signal: AbortSignal) {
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
  const rows = await loadStudentResultRows(assignments, item => getMySubmission(token, item.id, signal))
  return { rows, pagination, page }
}

export async function loadStudentResultRows<TAssignment extends { id: string }>(
  assignments: TAssignment[],
  getSubmission: (assignment: TAssignment) => Promise<StudentSubmissionView | null>,
): Promise<StudentResultRow<TAssignment>[]> {
  return Promise.all(assignments.map(async assignment => {
    let submission: StudentSubmissionView | null
    try {
      submission = await getSubmission(assignment)
    } catch (cause) {
      return {
        assignment,
        submission: null,
        submissionError: errorMessage(cause, 'Could not load submission status.'),
        rubric: null,
        rubricError: null,
      }
    }

    return { assignment, submission, submissionError: null, rubric: null, rubricError: null }
  }))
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
