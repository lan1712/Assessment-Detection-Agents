import { apiRequest } from '../../../shared/api/client.ts'
import { MAX_TEST_CASES } from './assignmentWizardProgress.ts'
import type {
  AssignmentApiResponse,
  AssignmentDraftInput,
  LecturerAssignmentDetail,
  AssignmentPagination,
  AssignmentRubricCriterion,
  AssignmentSummary,
  AssignmentTestCase,
  OpenAssignmentResult,
} from './assignment.types.ts'

const assignmentsPath = '/api/v1/assignments'

function unwrap<T>(response: AssignmentApiResponse<T> | undefined): T {
  if (!response?.success || response.data === undefined) throw new Error('The assignment API returned an invalid response.')
  return response.data
}

export async function createDraft(token: string, input: AssignmentDraftInput, idempotencyKey: string): Promise<AssignmentSummary> {
  const response = await apiRequest<AssignmentApiResponse<AssignmentSummary>>(assignmentsPath, {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': idempotencyKey },
    body: input,
  })
  return unwrap(response)
}

export async function updateDraft(token: string, assignmentId: string, input: AssignmentDraftInput): Promise<AssignmentSummary> {
  const response = await apiRequest<AssignmentApiResponse<AssignmentSummary>>(`${assignmentsPath}/${assignmentId}`, {
    method: 'PATCH',
    token,
    body: input,
  })
  return unwrap(response)
}

export async function replaceTestCases(token: string, assignmentId: string, testCases: AssignmentTestCase[]): Promise<AssignmentTestCase[]> {
  if (testCases.length > MAX_TEST_CASES) throw new Error(`Use at most ${MAX_TEST_CASES} test cases.`)
  const response = await apiRequest<AssignmentApiResponse<{ test_cases: AssignmentTestCase[] }>>(`${assignmentsPath}/${assignmentId}/test-cases`, {
    method: 'PUT',
    token,
    body: { test_cases: testCases },
  })
  return unwrap(response).test_cases
}

export function hasCorrectness(criteria: AssignmentRubricCriterion[]) {
  return criteria.some(item => item.criterion_key === 'correctness')
}

export async function replaceRubric(token: string, assignmentId: string, criteria: AssignmentRubricCriterion[]): Promise<AssignmentRubricCriterion[]> {
  if (!hasCorrectness(criteria)) throw new Error('The rubric requires the exact key correctness.')
  const response = await apiRequest<AssignmentApiResponse<{ criteria: AssignmentRubricCriterion[] }>>(`${assignmentsPath}/${assignmentId}/rubric`, {
    method: 'PUT',
    token,
    body: { criteria },
  })
  return unwrap(response).criteria
}

export async function openAssignment(token: string, assignmentId: string): Promise<OpenAssignmentResult> {
  const response = await apiRequest<AssignmentApiResponse<OpenAssignmentResult>>(`${assignmentsPath}/${assignmentId}/open`, {
    method: 'POST',
    token,
  })
  return unwrap(response)
}

export async function listAssignments(token: string, page = 1, limit = 20, signal?: AbortSignal): Promise<{ assignments: AssignmentSummary[]; pagination: AssignmentPagination }> {
  const response = await apiRequest<AssignmentApiResponse<AssignmentSummary[]> & { pagination: AssignmentPagination }>(`${assignmentsPath}?page=${page}&limit=${limit}`, { token, signal })
  return { assignments: unwrap(response), pagination: response.pagination }
}

export async function getAssignment(token: string, assignmentId: string, signal?: AbortSignal): Promise<LecturerAssignmentDetail> {
  const response = await apiRequest<AssignmentApiResponse<LecturerAssignmentDetail>>(`${assignmentsPath}/${encodeURIComponent(assignmentId)}`, { token, signal })
  return unwrap(response)
}

export async function listAllAssignments(token: string, signal?: AbortSignal) {
  const first = await listAssignments(token, 1, 100, signal)
  const assignments = [...first.assignments]
  for (let page = 2; page <= first.pagination.total_pages; page++) {
    signal?.throwIfAborted()
    const next = await listAssignments(token, page, 100, signal)
    if (next.pagination.total !== first.pagination.total || next.pagination.total_pages !== first.pagination.total_pages) {
      throw new Error('The assignment list changed while loading. Refresh to see current totals.')
    }
    assignments.push(...next.assignments)
  }
  const total = first.pagination.total
  if (assignments.length !== total || new Set(assignments.map(item => item.id)).size !== total) {
    throw new Error('The assignment list changed while loading. Refresh to see current totals.')
  }
  return { assignments, total }
}
