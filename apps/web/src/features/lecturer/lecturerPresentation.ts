import type { GradebookRow, JobRow, LecturerAssignment } from './lecturer.types.ts'
import type { AssignmentStatus } from './assignments/assignment.types.ts'
import type { StatusTone } from '../../shared/components/StatusBadge.tsx'
import type { ReviewDetail } from './submissions/review.api.ts'

export function latestJobs(detail: ReviewDetail) {
  const latest = new Map<JobRow['stage'], ReviewDetail['jobs'][number]>()
  for (const job of detail.jobs) {
    const previous = latest.get(job.stage)
    if (!previous || previous.generation < job.generation) latest.set(job.stage, job)
  }
  return latest
}

export function jobLabel(state: JobRow['state']) {
  return ({
    PENDING_DISPATCH: 'Waiting for dispatch', QUEUED: 'Queued', RUNNING: 'Running',
    RETRY_WAIT: 'Waiting for retry', SUCCEEDED: 'Completed', FAILED: 'Failed',
  } as const)[state] ?? 'Status unavailable'
}

export function reviewDelay(detail: ReviewDetail) {
  if (detail.assessment_blocker || detail.evaluation?.publication_status === 'PUBLISHED') return null
  if (detail.evaluation?.publication_status === 'PENDING_REVIEW') return 30000
  const jobs = [...latestJobs(detail).values()]
  if (jobs.some(job => ['PENDING_DISPATCH', 'QUEUED', 'RUNNING'].includes(job.state))) return 5000
  if (jobs.some(job => job.state === 'FAILED') && !jobs.some(job => job.state === 'RETRY_WAIT')) return null
  return 30000
}

export function gradebookDelay(status: AssignmentStatus, rows: GradebookRow[]) {
  const pending = rows.filter(row => !row.blocked && row.publication !== 'Published')
  if (pending.some(row => row.publication === 'Unpublished')) return 5000
  return pending.length || status === 'OPEN' ? 30000 : null
}

export function assignmentTone(status: LecturerAssignment['status'] | AssignmentStatus): StatusTone {
  if (status === 'Open' || status === 'OPEN' || status === 'COMPLETED' || status === 'Completed') return 'positive'
  if (status === 'Grading' || status === 'GRADING') return 'info'
  if (status === 'CLOSED' || status === 'Closed') return 'danger'
  if (status === 'Draft' || status === 'DRAFT') return 'neutral'
  return 'pending'
}

export function jobTone(state: JobRow['state']): StatusTone {
  if (state === 'SUCCEEDED') return 'positive'
  if (state === 'FAILED') return 'danger'
  if (state === 'RETRY_WAIT' || state === 'PENDING_DISPATCH') return 'pending'
  return 'info'
}

export function publicationTone(status: GradebookRow['publication']): StatusTone {
  if (status === 'Published') return 'positive'
  if (status === 'Pending review') return 'pending'
  return 'neutral'
}
