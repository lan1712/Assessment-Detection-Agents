import { displayState } from './jobPresentation.ts'
export { displayState, languages, stages, states } from './jobPresentation.ts'
import { jobRows } from '../../../mocks/fixtures/jobs.ts'
import type { DeliveryJob } from '../../../shared/api/v2/types.ts'

type JobOptions = { scenario?: 'empty' | 'error'; delayMs?: number }

export async function listMockJobs({ scenario, delayMs = 180 }: JobOptions = {}): Promise<DeliveryJob[]> {
  await new Promise(resolve => setTimeout(resolve, delayMs))
  if (scenario === 'error') throw new Error('Could not load mock jobs.')
  return scenario === 'empty' ? [] : jobRows
}

export type Filters = { stage?: string; language?: string; state?: string }

export function filterJobs(rows: DeliveryJob[], filters: Filters) {
  return rows.filter(job => (!filters.stage || filters.stage === job.stage)
    && (!filters.language || filters.language === job.language)
    && (!filters.state || filters.state === displayState(job)))
}
