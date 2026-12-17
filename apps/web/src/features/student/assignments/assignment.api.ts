import { apiRequest } from '../../../shared/api/client.ts'
import type {
  StudentAssignmentDetail,
  StudentAssignmentPagination,
  StudentAssignmentSummary,
  StudentJoinResult,
} from './assignment.types.ts'

type ApiResponse<T> = { success: true; data: T }
const assignmentsPath = '/api/v1/assignments'

function unwrap<T>(response: ApiResponse<T> | undefined): T {
  if (!response?.success || response.data === undefined) throw new Error('The assignment API returned an invalid response.')
  return response.data
}

export async function joinAssignment(token: string, joinCode: string): Promise<StudentJoinResult> {
  const response = await apiRequest<ApiResponse<StudentJoinResult>>(`${assignmentsPath}/join`, {
    method: 'POST',
    token,
    body: { join_code: joinCode },
  })
  return unwrap(response)
}

export async function listAssignments(token: string, page = 1, limit = 20, signal?: AbortSignal): Promise<{ assignments: StudentAssignmentSummary[]; pagination: StudentAssignmentPagination }> {
  const response = await apiRequest<ApiResponse<StudentAssignmentSummary[]> & { pagination: StudentAssignmentPagination }>(`${assignmentsPath}?page=${page}&limit=${limit}`, { token, signal })
  return { assignments: unwrap(response), pagination: response.pagination }
}

export async function getAssignment(token: string, assignmentId: string, signal?: AbortSignal): Promise<StudentAssignmentDetail> {
  const response = await apiRequest<ApiResponse<StudentAssignmentDetail>>(`${assignmentsPath}/${encodeURIComponent(assignmentId)}`, { token, signal })
  return unwrap(response)
}

export async function listAllAssignments(token: string, signal?: AbortSignal): Promise<StudentAssignmentSummary[]> {
  const first = await listAssignments(token, 1, 100, signal)
  const rows = [...first.assignments]
  for (let page = 2; page <= first.pagination.total_pages; page++) {
    signal?.throwIfAborted()
    const next = await listAssignments(token, page, 100, signal)
    if (next.pagination.total_pages !== first.pagination.total_pages || next.pagination.total !== first.pagination.total) {
      throw new Error('The assignment list changed. Refresh to see current assignments.')
    }
    rows.push(...next.assignments)
  }
  if ((first.pagination.total !== undefined && rows.length !== first.pagination.total) || new Set(rows.map(item => item.id)).size !== rows.length) {
    throw new Error('The assignment list changed. Refresh to see current assignments.')
  }
  return rows
}
