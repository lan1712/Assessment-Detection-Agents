import { ApiError } from '../../../shared/api/errors.ts'
import { apiRequest } from '../../../shared/api/client.ts'
import type { SubmissionReceipt, StudentSubmissionView } from './submission.types.ts'

type ApiResponse<T> = { success: true; data: T }

function submissionPath(assignmentId: string) {
  return `/api/v1/assignments/${encodeURIComponent(assignmentId)}/submissions`
}

function unwrap<T>(response: ApiResponse<T> | undefined): T {
  if (!response?.success || response.data === undefined) throw new Error('The submission API returned an invalid response.')
  return response.data
}

export async function submitSolution(token: string, assignmentId: string, file: File): Promise<SubmissionReceipt> {
  const form = new FormData()
  form.append('file', file, file.name)
  const response = await apiRequest<ApiResponse<SubmissionReceipt>>(submissionPath(assignmentId), {
    method: 'POST',
    token,
    body: form,
  })
  return unwrap(response)
}

export async function getMySubmission(token: string, assignmentId: string): Promise<StudentSubmissionView | null> {
  try {
    const response = await apiRequest<ApiResponse<StudentSubmissionView>>(`${submissionPath(assignmentId)}/me`, { token })
    const { submission, processing_status, result, sandbox, code_metrics } = unwrap(response)
    const published = processing_status === 'PUBLISHED'
    return {
      submission, processing_status,
      result: published ? result : null,
      sandbox: published ? sandbox : null,
      code_metrics: published ? code_metrics : null,
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.code === 'SUBMISSION_NOT_FOUND') return null
    throw error
  }
}
