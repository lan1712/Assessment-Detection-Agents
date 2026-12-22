import { jobRows } from '../../../mocks/fixtures/jobs.ts'
import type { JobRow } from '../lecturer.types.ts'

type JobOptions = { scenario?: 'empty' | 'error'; delayMs?: number }

export async function listMockJobs({ scenario, delayMs = 180 }: JobOptions = {}): Promise<JobRow[]> {
  await new Promise(resolve => setTimeout(resolve, delayMs))
  if (scenario === 'error') throw new Error('Could not load mock jobs.')
  return scenario === 'empty' ? [] : jobRows
}
