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

type ResultRow = Pick<Delivery, 'id' | 'deadline_at'> & { title: string; view: View; scheduled?: boolean; terminal?: boolean; error?: string }
export function needsPolling(row: ResultRow) {
  return !row.scheduled && !row.terminal
}
type Reads = Pick<V2Client, 'myDeliveries' | 'myResult' | 'openAssignment'>

async function readView(api: Pick<Reads, 'myResult'>, id: string, signal: AbortSignal) {
  try {
    const result = await api.myResult(id, signal)
    return { view: resultView(result), error: undefined, terminal: result.status === 'PUBLISHED' || result.status === 'FAILED' }
  }
  catch (error) {
    // Only a confirmed pending submission should schedule another read.
    const missing = error instanceof ApiError && error.status === 404 && error.code === 'NOT_FOUND'
    return { terminal: true, error: missing ? undefined : readError(error),
      view: { label: missing ? 'Not submitted' : 'Result unavailable' } }
  }
}

// Revalidate only the visible results, never retaining the last grade on a failed lookup.
export async function refreshResults(api: Pick<Reads, 'myResult'>, rows: ResultRow[], signal: AbortSignal, mode: 'refresh' | 'poll' = 'refresh') {
  signal.throwIfAborted()
  const updated = await Promise.all(rows.map(async row => row.scheduled || (mode === 'poll' && !needsPolling(row)) ? row :
    { ...row, ...await readView(api, row.id, signal) }))
  signal.throwIfAborted()
  return updated
}

async function readRow(api: Reads, row: Delivery, signal: AbortSignal): Promise<ResultRow> {
  const { id, deadline_at } = row
  const fallback = 'Delivery ' + id.slice(-8)
  if (row.status === 'SCHEDULED') return { id, deadline_at, title: fallback, scheduled: true, view: { label: 'Not open yet' } }
  // Review 05 staging lists IDs and dates only. Never retain the statement, templates or tests.
  const [title, result] = await Promise.all([
    api.openAssignment(id, signal).then(problem => problem.title.trim() || fallback, () => fallback),
    readView(api, id, signal),
  ])
  return { id, deadline_at, title, ...result }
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
