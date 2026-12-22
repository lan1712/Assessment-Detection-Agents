import { jobRows } from '../../../mocks/fixtures/jobs.ts'
import type { DeliveryJob } from '../../../shared/api/v2/types.ts'

type JobOptions = { scenario?: 'empty' | 'error'; delayMs?: number }

export async function listMockJobs({ scenario, delayMs = 180 }: JobOptions = {}): Promise<DeliveryJob[]> {
  await new Promise(resolve => setTimeout(resolve, delayMs))
  if (scenario === 'error') throw new Error('Could not load mock jobs.')
  return scenario === 'empty' ? [] : jobRows
}

export const states = {
  BLOCKED: 'Blocked', FAILED: 'Failed', AUTO_RETRY: 'Auto-retry',
  RUNNING: 'Running', QUEUED: 'Queued', SUCCEEDED: 'Succeeded',
} satisfies Record<DeliveryJob['state'] | 'AUTO_RETRY', string>

export const stages = {
  JUDGE: 'Judge', STATIC: 'Static analysis', SIMILARITY: 'Similarity', ASSESS: 'Assessment', VIVA: 'Viva',
} satisfies Record<DeliveryJob['stage'], string>

export const languages = { cpp: 'C++', python: 'Python' }

export function displayState(job: DeliveryJob) {
  return job.recovery_action === 'AUTO_RETRY' ? 'AUTO_RETRY' : job.state
}

export type Filters = { stage?: string; language?: string; state?: string }

export function filterJobs(rows: DeliveryJob[], filters: Filters) {
  return rows.filter(job => (!filters.stage || filters.stage === job.stage)
    && (!filters.language || filters.language === job.language)
    && (!filters.state || filters.state === displayState(job)))
}
