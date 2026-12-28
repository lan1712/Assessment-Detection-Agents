import type { V2Client } from '../../../app/workspace.ts'
import type { Delivery } from '../../../shared/api/v2/types.ts'
import { ApiError } from '../../../shared/api/errors.ts'
import { normalize } from '../../../shared/normalize.ts'
import { canSubmit } from '../submissions/solution.ts'

export type Entry = Delivery & { title: string; submitted?: boolean; checking?: boolean; titleVerified?: boolean }
export const filters = { all: 'All assignments', ready: 'To submit', scheduled: 'Upcoming', submitted: 'Submitted', closed: 'Closed' }
export type Filter = keyof typeof filters

// The snapshot belongs to one mounted student workspace. Store no problem bodies or receipts.
export function createCatalog(rows: Delivery[], now = Date.now()) {
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new ApiError('', 502, 'INVALID_RESPONSE')
  const sorted = [...rows].sort((a, b) => Date.parse(a.deadline_at) - Date.parse(b.deadline_at) || a.id.localeCompare(b.id))
  const titles = new Map<string, string>()
  const denied = new Set<string>()
  const submitted = new Map<string, boolean | undefined>()
  function entry(row: Delivery): Entry {
    const scheduled = upcoming(row, now)
    const title = !scheduled && !denied.has(row.id) && titles.get(row.revision_id)
    return {
      ...row,
      title: title || 'Delivery ' + row.id.slice(-8),
      titleVerified: !!title,
      checking: !scheduled && (!submitted.has(row.id) || !titles.has(row.revision_id)),
      submitted: scheduled || denied.has(row.id) ? undefined : submitted.get(row.id),
    }
  }
  return { sorted, titles, submitted, denied, entry, now }
}

export type Catalog = ReturnType<typeof createCatalog>
export function upcoming(row: Delivery, now: number) {
  return row.status === 'SCHEDULED' || Date.parse(row.opens_at) > now
}

type Parts = 'title' | 'receipt' | 'both'

// At most three deliveries at a time. A row may need both a title and a status.
export async function catalog(api: V2Client, rows: Delivery[], signal: AbortSignal, now = Date.now(),
  current?: Catalog, parts: Parts = 'both') {
  const snapshot = current ?? createCatalog(rows, now)
  const { titles, submitted, denied } = snapshot
  const started = new Set<string>()
  let index = 0
  let stopped = false
  function check(error: unknown, row: Delivery) {
    signal.throwIfAborted()
    // The Worker deliberately returns NOT_FOUND to students outside the recipient list.
    if (error instanceof ApiError && (error.status === 403 ||
        (error.status === 404 && error.code === 'NOT_FOUND'))) {
      denied.add(row.id)
      stopped = true
    }
    if (error instanceof ApiError && [401, 429].includes(error.status)) {
      stopped = true
      throw error
    }
  }
  async function title(row: Delivery) {
    if (titles.has(row.revision_id) || started.has(row.revision_id)) return
    started.add(row.revision_id)
    try {
      const problem = await api.openAssignment(row.id, signal)
      signal.throwIfAborted()
      titles.set(row.revision_id, problem.title.trim())
    } catch (error) {
      check(error, row)
      titles.set(row.revision_id, '')
    }
  }
  async function receipt(row: Delivery) {
    if (submitted.has(row.id)) return
    try {
      await api.mySubmission(row.id, signal)
      signal.throwIfAborted()
      submitted.set(row.id, true)
    } catch (error) {
      check(error, row)
      submitted.set(row.id, error instanceof ApiError && error.status === 404 && error.code === 'NO_SUBMISSION'
        ? false : undefined)
    }
  }
  async function worker() {
    while (!stopped && index < rows.length) {
      signal.throwIfAborted()
      const row = rows[index++]
      if (upcoming(row, now)) continue
      await Promise.all([parts !== 'receipt' && title(row), parts !== 'title' && receipt(row)])
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, rows.length) }, worker))
  signal.throwIfAborted()
  return (current ? rows : snapshot.sorted).map(snapshot.entry)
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

export function nextChange(rows: Delivery[], now: number) {
  let next: number | undefined
  for (const row of rows) {
    if (row.status !== 'OPEN' && row.status !== 'SCHEDULED') continue
    const time = Date.parse(row.status === 'SCHEDULED' || Date.parse(row.opens_at) > now ? row.opens_at : row.deadline_at)
    if (time > now && (next === undefined || time < next)) next = time
  }
  return next
}
