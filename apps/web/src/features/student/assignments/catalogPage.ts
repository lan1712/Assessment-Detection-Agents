import type { V2Client } from '../../../app/workspace.ts'
import { ApiError } from '../../../shared/api/errors.ts'
import { pageOf } from '../../../shared/assignmentSearch.tsx'
import { canSubmit } from '../submissions/solution.ts'
import { catalog, upcoming, selectRows, type Catalog, type Entry, type Filter } from './catalog.ts'

export type View = 'overview' | 'assignments' | 'submit'
export type Selection = { view: View; search: string; filter: Filter; requested: number }
export type Results = {
  page: ReturnType<typeof pageOf<Entry>>
  pending?: string
  more?: boolean
  incomplete?: boolean
  totals?: { submitted?: number; ready?: number }
}

const size = 8

export async function readCatalogPage(api: V2Client, snapshot: Catalog, selection: Selection,
  signal: AbortSignal, show: (result: Results) => void) {
  const { sorted, now, entry, titles, submitted } = snapshot
  const { view, search, filter, requested } = selection
  const overview = view === 'overview'
  const pageNumber = Number.isSafeInteger(requested) && requested > 0 ? requested : 1
  // Failures apply to the previous screen only. A new intent may retry them.
  for (const [id, value] of titles) if (!value) titles.delete(id)
  for (const [id, value] of submitted) if (value === undefined) submitted.delete(id)
  const read = async (rows: typeof sorted, parts: 'title' | 'receipt' | 'both') => {
    await catalog(api, rows, signal, now, snapshot, parts)
    if (snapshot.denied.size) throw new ApiError('', 403, 'FORBIDDEN')
  }
  const missingTitle = (row: Entry) => !upcoming(row, now) && !titles.get(row.revision_id)
  let candidates = sorted.filter(row => {
    if (filter === 'all') return true
    if (filter === 'scheduled') return upcoming(row, now)
    if (upcoming(row, now)) return false
    if (filter === 'closed') return !canSubmit(row, now)
    return filter === 'submitted' || canSubmit(row, now)
  })
  let incomplete = false
  if (search) {
    // A title outside the current page can match. Never guess from the first eight.
    const needsTitles = candidates.filter(row => !upcoming(row, now) && !titles.has(row.revision_id))
    if (needsTitles.length) {
      await new Promise<void>((resolve, reject) => {
        const cancel = () => { window.clearTimeout(timer); reject(signal.reason) }
        const timer = window.setTimeout(() => {
          signal.removeEventListener('abort', cancel)
          resolve()
        }, 220)
        signal.addEventListener('abort', cancel, { once: true })
      })
      await read(needsTitles, 'title')
    }
    const entries = candidates.map(entry)
    incomplete = entries.some(missingTitle)
    candidates = selectRows(entries, search, 'all', now)
  }

  // Count only verified submissions. For a ready list we need one extra match
  // to enable Next, not the receipts of every student delivery.
  let matches = candidates
  let more = false
  if (filter !== 'all' && filter !== 'scheduled') {
    const limit = overview ? 3 : filter === 'ready' && !search ? pageNumber * size + 1 : Infinity
    matches = []
    let offset = 0
    while (offset < candidates.length && matches.length < limit) {
      const remaining = limit - matches.length
      const batch = candidates.slice(offset, offset + (Number.isFinite(limit) ? Math.max(3, remaining) : candidates.length))
      offset += batch.length
      if (batch.some(row => !submitted.has(row.id))) await read(batch, 'receipt')
      for (const row of batch) {
        const sent = submitted.get(row.id)
        if (sent === undefined) incomplete = true
        else if (sent === (filter === 'submitted')) matches.push(row)
      }
    }
    more = offset < candidates.length
  }

  const slice = overview ? matches.slice(0, 3) : pageOf(matches, pageNumber, size).items
  const visible = () => {
    const page = pageOf((overview ? slice : matches).map(entry), overview ? 1 : pageNumber, size)
    if (more || incomplete) page.range = page.range.split(' of ')[0]
    return page
  }
  if (slice.some(row => !upcoming(row, now) && (!titles.has(row.revision_id) || !submitted.has(row.id)))) {
    show({ page: visible(), pending: 'Checking assignments…', more })
    await read(slice, 'both')
  }
  signal.throwIfAborted()
  const page = visible()
  incomplete ||= page.items.some(row => missingTitle(row) || (!upcoming(row, now) && row.submitted === undefined))
  if (!overview) return show({ page, incomplete, more })

  // Due next is usable before the all-delivery totals are known.
  const remaining = sorted.filter(row => !upcoming(row, now) && !submitted.has(row.id))
  if (remaining.length) {
    show({ page, pending: 'Checking progress…', incomplete })
    await read(remaining, 'receipt')
  }
  const unknown = sorted.filter(row => !upcoming(row, now) && submitted.get(row.id) === undefined)
  const totals = {
    submitted: unknown.length ? undefined : sorted.filter(row => submitted.get(row.id)).length,
    ready: unknown.some(row => canSubmit(row, now)) ? undefined :
      sorted.filter(row => canSubmit(row, now) && submitted.get(row.id) === false).length,
  }
  show({ page, totals, incomplete: incomplete || !!unknown.length })
}
