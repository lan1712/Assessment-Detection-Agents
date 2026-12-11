import type { GradebookRow, JobRow, LecturerAssignment } from './lecturer.types.ts'
import type { StatusTone } from '../../shared/components/StatusBadge.tsx'

export function assignmentTone(status: LecturerAssignment['status']): StatusTone {
  if (status === 'Open') return 'positive'
  if (status === 'Grading') return 'info'
  if (status === 'Draft') return 'neutral'
  return 'pending'
}

export function jobTone(state: JobRow['state']): StatusTone {
  if (state === 'SUCCEEDED') return 'positive'
  if (state === 'FAILED') return 'danger'
  if (state === 'RETRY_WAIT') return 'pending'
  return 'info'
}

export function publicationTone(status: GradebookRow['publication']): StatusTone {
  if (status === 'Published') return 'positive'
  if (status === 'Pending review') return 'pending'
  return 'neutral'
}
