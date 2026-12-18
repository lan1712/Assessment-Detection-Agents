import { apiRequest } from './client.ts'

export type Source = { submission_id: string; source_code: string; original_filename: string; language: string }

export function submissionUrl(assignment: string, submission: string) {
  return `/api/v1/assignments/${encodeURIComponent(assignment)}/submissions/${encodeURIComponent(submission)}`
}

export async function getSource(token: string, assignment: string, submission: string): Promise<Source> {
  const result = await apiRequest<{ success: boolean; data: Source }>(submissionUrl(assignment, submission) + '/source', { token })
  if (!result?.success || result.data?.submission_id !== submission || typeof result.data.source_code !== 'string') {
    throw new Error('Invalid source response.')
  }
  return result.data
}
