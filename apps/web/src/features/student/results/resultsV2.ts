import type { V2Client } from '../../../app/workspace.ts'
import { ApiError, readError } from '../../../shared/api/errors.ts'
import type { Delivery, StudentResult } from '../../../shared/api/v2/types.ts'

const labels: Record<Exclude<StudentResult['status'], 'PUBLISHED'>, string> = {
  SUBMITTED: 'Submitted',
  PROCESSING: 'Processing',
  WAITING_SIMILARITY: 'Waiting for similarity check',
  GRADING: 'Grading in progress',
  WAITING_DEADLINE: 'Waiting for the publication deadline',
  PENDING_REVIEW: 'Pending review',
  HELD: 'Score on hold',
  MEET_LECTURER: 'Meet your lecturer for an oral review.',
  FAILED: 'Grading failed. Contact your lecturer.',
}

type View = { label: string; score?: never; ai?: never; teacher?: never }
  | { label: 'Published'; score: number; ai: string; teacher?: string }

export function resultView(result: StudentResult): View {
  if (result.status !== 'PUBLISHED') return { label: labels[result.status] }
  return { label: 'Published', score: result.final_score, ai: result.ai_feedback, teacher: result.teacher_feedback }
}

type ResultRow = Pick<Delivery, 'id' | 'deadline_at'> & { title: string; fallbackTitle?: boolean; view: View; restricted?: boolean; scheduled?: boolean; terminal?: boolean; error?: string }
export function needsPolling(row: ResultRow) {
  return !row.scheduled && !row.terminal
}
type Reads = Pick<V2Client, 'myDeliveries' | 'myResult' | 'mySubmission' | 'openAssignment'>

type ResultReads = Pick<Reads, 'myResult' | 'mySubmission'>

function unavailable(error: unknown, accessCheck = false) {
  const denied = error instanceof ApiError && (error.status === 401 || error.status === 403 ||
    (accessCheck && error.status === 404) || (error.status === 409 && error.code === 'NOT_OPEN'))
  const failure = { terminal: true, error: readError(error), view: { label: 'Result unavailable' } }
  // Replace the previous projection on both initial reads and polling.
  return denied ? { ...failure, restricted: true, title: '', deadline_at: '' } : failure
}

async function readView(api: ResultReads, id: string, signal: AbortSignal,
  assignment?: Promise<{ title: string } | { error: unknown }>) {
  try {
    const result = await api.myResult(id, signal)
    return { view: resultView(result), error: undefined, terminal: result.status === 'PUBLISHED' || result.status === 'FAILED' }
  } catch (error) {
    // NOT_FOUND is ambiguous. Only the receipt endpoint can confirm a missing submission.
    if (error instanceof ApiError && error.status === 404 && error.code === 'NOT_FOUND') {
      if (assignment && 'error' in await assignment) return unavailable(error)
      signal.throwIfAborted()
      try {
        await api.mySubmission(id, signal)
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 404 && cause.code === 'NO_SUBMISSION')
          return { terminal: true, error: undefined, view: { label: 'Not submitted' } }
        return unavailable(cause, true)
      }
    }
    return unavailable(error)
  }
}

// Revalidate only the visible results, never retaining the last grade on a failed lookup.
export async function refreshResults(api: ResultReads, rows: ResultRow[], signal: AbortSignal,
  mode: 'refresh' | 'poll' = 'refresh', onRestricted?: (row: ResultRow) => void) {
  signal.throwIfAborted()
  const updated = await Promise.all(rows.map(async row => {
    if (row.scheduled || row.restricted || (mode === 'poll' && !needsPolling(row))) return row
    const next: ResultRow = { ...row, ...await readView(api, row.id, signal) }
    signal.throwIfAborted()
    if (next.restricted) onRestricted?.(next)
    return next
  }))
  signal.throwIfAborted()
  return updated
}

async function readRow(api: Reads, row: Delivery, signal: AbortSignal): Promise<ResultRow> {
  const { id, deadline_at } = row
  const fallback = 'Delivery ' + id.slice(-8)
  if (row.status === 'SCHEDULED') return { id, deadline_at, title: fallback, fallbackTitle: true, scheduled: true, view: { label: 'Not open yet' } }
  // Review 05 staging lists IDs and dates only. Never retain the statement, templates or tests.
  const assignment = api.openAssignment(id, signal).then(
    problem => ({ title: problem.title.trim() }), (error: unknown) => ({ error }))
  const [access, result] = await Promise.all([assignment, readView(api, id, signal, assignment)])
  const title = 'error' in access ? '' : access.title
  const projected: ResultRow = { id, deadline_at, title: title || fallback, ...(!title && { fallbackTitle: true }), ...result }
  if ('error' in access && !projected.restricted)
    return { id, deadline_at, title: fallback, fallbackTitle: true, ...unavailable(access.error, true) }
  return projected
}

const pageSize = 5
export async function readPage(api: Reads, id: string | undefined, requested: number, signal: AbortSignal) {
  const deliveries = await api.myDeliveries(signal)
  signal.throwIfAborted()
  const items = id ? deliveries.filter(row => row.id === id) : deliveries
  if (id && !items.length) throw new ApiError('Unknown delivery', 404)
  const pages = Math.max(1, Math.ceil(items.length / pageSize))
  const page = Math.min(pages, Math.max(1, requested))
  const visible = items.slice((page - 1) * pageSize, page * pageSize)
  const rows = await Promise.all(visible.map(row => readRow(api, row, signal)))
  signal.throwIfAborted()
  return { rows, pages, page }
}
