import { ApiError } from '../../../shared/api/errors.ts'
import { apiRequest } from '../../../shared/api/client.ts'
import { readSource } from './readSource.ts'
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
  await readSource(file).catch(() => { throw new Error('Choose a readable UTF-8 source file.') })
  const form = new FormData()
  form.append('file', file, file.name)
  const response = await apiRequest<ApiResponse<SubmissionReceipt>>(submissionPath(assignmentId), {
    method: 'POST',
    token,
    body: form,
  })
  return unwrap(response)
}

export async function refreshKnownSubmission(token: string, assignmentId: string, id: string, signal: AbortSignal) {
  const next = await getMySubmission(token, assignmentId, signal)
  if (!next || next.submission.id !== id || next.submission.assignment_id !== assignmentId) {
    throw new Error('The existing submission could not be confirmed.')
  }
  return next
}

export async function getMySubmission(token: string, assignmentId: string, signal?: AbortSignal): Promise<StudentSubmissionView | null> {
  try {
    const response = await apiRequest<ApiResponse<StudentSubmissionView>>(`${submissionPath(assignmentId)}/me`, { token, signal })
    const { submission, processing_status, result, sandbox, code_metrics } = unwrap(response)
    if (!submission?.id || submission.assignment_id !== assignmentId) {
      throw new Error('The existing submission could not be confirmed.')
    }
    if (!['ACCEPTED', 'JUDGING', 'WAITING_EVIDENCE', 'ASSESSING', 'PENDING_REVIEW', 'PUBLISHED', 'PROCESSING_ERROR'].includes(processing_status)) {
      throw new Error('Submission status could not be confirmed.')
    }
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

export function uncertainSubmissionKey(userId: string, assignmentId: string) {
  return `codentity:submission-uncertain:${userId}:${assignmentId}`
}

export async function checkedSubmission(token: string, assignmentId: string, signal: AbortSignal, userId?: string) {
  const view = await getMySubmission(token, assignmentId, signal)
  if (!view && userId && sessionStorage.getItem(uncertainSubmissionKey(userId, assignmentId)) === '1') {
    throw new Error('Submission not confirmed.')
  }
  return view
}
