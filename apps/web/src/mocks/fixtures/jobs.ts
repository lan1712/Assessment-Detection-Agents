import type { JobRow } from '../../features/lecturer/lecturer.types.ts'

// Synthetic high-level statuses only. Internal job payloads are deliberately omitted.
export const jobRows: JobRow[] = [
  { id: 'JOB-001', stage: 'JUDGE', state: 'SUCCEEDED', updated: 'A moment ago' },
  { id: 'JOB-002', stage: 'STATIC', state: 'SUCCEEDED', updated: '2 min ago' },
  { id: 'JOB-003', stage: 'SIMILARITY', state: 'RETRY_WAIT', updated: '3 min ago' },
  { id: 'JOB-004', stage: 'JUDGE', state: 'FAILED', updated: '5 min ago' },
]
