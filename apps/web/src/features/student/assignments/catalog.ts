import type { V2Client } from '../../../app/workspace.ts'
import type { Delivery } from '../../../shared/api/v2/types.ts'
import { ApiError } from '../../../shared/api/errors.ts'
import { normalize } from '../../../shared/normalize.ts'
import { canSubmit } from '../submissions/solution.ts'

export type Entry = Delivery & { title: string; submitted?: boolean }
export const filters = { all: 'All assignments', ready: 'To submit', scheduled: 'Upcoming', submitted: 'Submitted', closed: 'Closed' }
export type Filter = keyof typeof filters

export async function catalog(api: V2Client, rows: Delivery[], signal: AbortSignal, now = Date.now()) {
  const titles = new Map<string, Promise<string>>()
  const entries: Entry[] = []
  let index = 0
  // The staging list lacks titles and personal status. Limit parallel reads and share titles only within this session snapshot.
  async function worker() {
    while (index < rows.length) {
      signal.throwIfAborted()
      const row = rows[index++]
      const upcoming = row.status === 'SCHEDULED' || Date.parse(row.opens_at) > now
      let title = upcoming ? undefined : titles.get(row.revision_id)
      if (!upcoming && !title) {
        title = api.openAssignment(row.id, signal).then(problem => problem.title.trim(), () => '')
        titles.set(row.revision_id, title)
      }
      const submitted = upcoming ? undefined : await api.mySubmission(row.id, signal).then(() => true, error =>
        error instanceof ApiError && error.status === 404 && error.code === 'NO_SUBMISSION' ? false : undefined)
      entries.push({ ...row, title: await title || 'Delivery ' + row.id.slice(-8), submitted })
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, rows.length) }, worker))
  signal.throwIfAborted()
  return entries.sort((a, b) => Date.parse(a.deadline_at) - Date.parse(b.deadline_at) || a.id.localeCompare(b.id))
}

export function state(row: Entry, now: number) {
  if (row.status === 'SCHEDULED' || Date.parse(row.opens_at) > now) return 'scheduled'
  if (row.submitted) return 'submitted'
  if (!canSubmit(row, now)) return 'closed'
  return row.submitted === false ? 'ready' : 'unknown'
}

export function selectRows(rows: Entry[], search: string, filter: Filter, now: number) {
  const term = normalize(search)
  return rows.filter(row => (filter === 'all' || state(row, now) === filter) &&
    (!term || normalize(row.title + ' ' + row.id).includes(term)))
}

export function nextChange(rows: Entry[], now: number) {
  let next: number | undefined
  for (const row of rows) {
    if (row.status !== 'OPEN' && row.status !== 'SCHEDULED') continue
    const time = Date.parse(row.status === 'OPEN' ? row.deadline_at : row.opens_at)
    if (time > now && (next === undefined || time < next)) next = time
  }
  return next
}
