import type { V2Client } from '../../../app/workspace.ts'
import { ApiError } from '../../../shared/api/errors.ts'
import { pageOf } from '../../../shared/assignmentSearch.tsx'
import { canSubmit } from '../submissions/solution.ts'
import { catalog, maxReads, upcoming, selectRows, type Catalog, type Entry, type Filter } from './catalog.ts'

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
  const needsStatus = filter !== 'all' && filter !== 'scheduled'
  const candidates = sorted.filter(row => {
    if (filter === 'all') return true
    if (filter === 'scheduled') return upcoming(row, now)
    if (upcoming(row, now)) return false
    const sent = submitted.get(row.id)
    if (filter === 'submitted') return sent !== false
    return !sent && canSubmit(row, now) === (filter === 'ready')
  })
  const needsTitle = (row: typeof sorted[number]) =>
    !!search && !upcoming(row, now) && !titles.has(row.revision_id)
  if (search !== snapshot.lastSearch && candidates.some(needsTitle)) {
    await new Promise<void>((resolve, reject) => {
      const cancel = () => { window.clearTimeout(timer); reject(signal.reason) }
      const timer = window.setTimeout(() => {
        signal.removeEventListener('abort', cancel)
        resolve()
      }, 220)
      signal.addEventListener('abort', cancel, { once: true })
    })
  }

  snapshot.lastSearch = search
  let incomplete = false
  let matches = candidates
  let more = false
  if (search || needsStatus) {
    // Scan in deadline order until Next is proven. A rare match can still be anywhere.
    const limit = overview ? 3 : pageNumber * size + 1
    const start = (pageNumber - 1) * size
    matches = []
    let offset = 0
    let previewed = false
    while (offset < candidates.length) {
      signal.throwIfAborted()
      const count = Math.min(maxReads, Math.max(3, limit - matches.length))
      const batch = candidates.slice(offset, offset + count)
      const readTitles = batch.some(needsTitle)
      if (matches.length >= limit && readTitles) break
      if (readTitles) await read(batch, 'title')
      let eligible = batch
      if (search) {
        const entries = batch.map(entry)
        incomplete ||= entries.some(missingTitle)
        eligible = selectRows(entries, search, 'all', now)
      }
      if (needsStatus && eligible.some(row => !submitted.has(row.id))) {
        if (matches.length >= limit) break
        await read(eligible, 'receipt')
      }
      for (const row of eligible) {
        const sent = submitted.get(row.id)
        if (needsStatus && sent === undefined) incomplete = true
        else if (!needsStatus || sent === (filter === 'submitted')) matches.push(row)
      }
      offset += batch.length

      // Offer verified editors while checking the rest of the page.
      if (view === 'submit' && !previewed && offset < candidates.length &&
          matches.length > start && matches.length < limit) {
        const first = matches.slice(start)
        if (first.some(row => !titles.has(row.revision_id))) await read(first, 'title')
        const page = pageOf(matches.map(entry), pageNumber, size)
        page.range = page.range.split(' of ')[0]
        show({ page, pending: 'Checking submission status…', more: true })
        previewed = true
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
    await read(slice, needsStatus ? 'title' : search ? 'receipt' : 'both')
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
