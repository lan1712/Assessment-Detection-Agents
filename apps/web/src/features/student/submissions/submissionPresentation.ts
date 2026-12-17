import type { StatusTone } from '../../../shared/components/StatusBadge.tsx'
import type { SubmissionProcessingStatus } from './submission.types.ts'

export function submissionDelay(status?: SubmissionProcessingStatus) {
  switch (status) {
    case 'ACCEPTED':
    case 'JUDGING':
    case 'ASSESSING': return 5000
    case 'WAITING_EVIDENCE':
    case 'PENDING_REVIEW': return 30000
    default: return null
  }
}

export function submissionStatusLabel(status: SubmissionProcessingStatus): string {
  switch (status) {
    case 'ACCEPTED': return 'Accepted'
    case 'JUDGING': return 'Running test cases'
    case 'WAITING_EVIDENCE': return 'Waiting for processing'
    case 'ASSESSING': return 'AI assessment in progress'
    case 'PENDING_REVIEW': return 'Pending lecturer review'
    case 'PUBLISHED': return 'Result published'
    case 'PROCESSING_ERROR': return 'Processing issue'
  }
}

export function submissionStatusTone(status: SubmissionProcessingStatus): StatusTone {
  if (status === 'PUBLISHED') return 'positive'
  if (status === 'PROCESSING_ERROR') return 'danger'
  if (status === 'ACCEPTED') return 'info'
  return 'pending'
}
