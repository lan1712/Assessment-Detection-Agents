import type { DeliveryJob, JobQuery } from '../../../shared/api/v2/types.ts'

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

export type ServerFilters = Pick<JobQuery, 'stage' | 'state' | 'language'>
type Monitor = { filters: ServerFilters; cursors: string[] }
type Action = { next: string } | { previous: true } | { filters: ServerFilters }

export function jobFilters(values: Partial<Record<keyof ServerFilters, string>>): ServerFilters {
  const { stage, state, language } = values
  return {
    ...(stage && Object.hasOwn(stages, stage) && { stage: stage as JobQuery['stage'] }),
    ...(state && state !== 'AUTO_RETRY' && Object.hasOwn(states, state) && { state: state as JobQuery['state'] }),
    ...(language && Object.hasOwn(languages, language) && { language: language as JobQuery['language'] }),
  }
}

export function nextJobQuery(current: Monitor, action: Action): Monitor {
  if ('filters' in action) return { filters: action.filters, cursors: [] }
  if ('previous' in action) return { ...current, cursors: current.cursors.slice(0, -1) }
  if (!action.next || current.cursors.includes(action.next)) return current
  return { ...current, cursors: [...current.cursors, action.next] }
}
