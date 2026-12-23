import type { DeliveryJob } from '../../shared/api/v2/types.ts'

function id(n: number) {
  return '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
}

const defaults = { generation: 1, attempts: 1, max_attempts: 3 }

// A fixed snapshot of one synthetic delivery, not jobs created by the mock upload form.
export const jobRows: DeliveryJob[] = [
  { ...defaults, job_id: id(1), stage: 'ASSESS', language: 'cpp', submission_id: id(101),
    state: 'BLOCKED', recovery_action: 'CONTACT_SUPPORT', blocker_code: 'EVIDENCE_INVALID' },
  { ...defaults, job_id: id(2), stage: 'JUDGE', language: 'python', submission_id: id(102),
    state: 'FAILED', attempts: 3, recovery_action: 'CONTACT_SUPPORT', blocker_code: 'JUDGE_UNAVAILABLE' },
  { ...defaults, job_id: id(3), stage: 'SIMILARITY', language: 'python',
    state: 'QUEUED', recovery_action: 'AUTO_RETRY', reason_code: 'SIMILARITY_UNAVAILABLE',
    next_retry_at: '2026-12-21T03:15:00Z' },
  { ...defaults, job_id: id(4), stage: 'VIVA', language: 'cpp', submission_id: id(103),
    state: 'RUNNING', recovery_action: 'NONE' },
  { ...defaults, job_id: id(5), stage: 'ASSESS', language: 'cpp', submission_id: id(104),
    state: 'QUEUED', attempts: 0, recovery_action: 'NONE' },
  { ...defaults, job_id: id(6), stage: 'JUDGE', language: 'cpp', submission_id: id(101),
    state: 'SUCCEEDED', recovery_action: 'NONE' },
  { ...defaults, job_id: id(7), stage: 'STATIC', language: 'cpp', submission_id: id(101),
    state: 'SUCCEEDED', recovery_action: 'NONE' },
  { ...defaults, job_id: id(8), stage: 'SIMILARITY', language: 'cpp',
    state: 'SUCCEEDED', recovery_action: 'NONE' },
]
