import { ApiError } from '../errors.ts'
import type { Delivery } from './types.ts'

const version = (row: Delivery) => [row.class_id, row.revision_id, row.revision].join(':')
type Resource = 'list' | 'assignment' | 'receipt' | 'result'
type Change = { rows: Delivery[] } | { id?: string; denial?: ApiError }
type Listener = (change: Change) => void

export function deliveryDenied(cause: unknown, resource: Resource): cause is ApiError {
  if (!(cause instanceof ApiError)) return false
  // Results may not exist yet. Only the receipt endpoint can confirm no submission.
  if (cause.status === 404) return resource !== 'result' &&
    !(resource === 'receipt' && cause.code === 'NO_SUBMISSION')
  return cause.status === 403 || (cause.status === 409 && cause.code === 'NOT_OPEN')
}

// One authenticated client owns these positive checks, even between catalog mounts.
// Never retain a title, receipt body or a negative result.
export function submissionHistory() {
  const confirmed = new Map<string, string>()
  const listeners = new Map<Listener, Delivery[]>()

  function retain(rows: Delivery[]) {
    if (!confirmed.size && !listeners.size) return rows
    const now = Date.now()
    const current = new Map(rows.map(row => [row.id, row]))
    for (const [id, key] of confirmed) {
      const row = current.get(id)
      if (!row || row.status === 'SCHEDULED' || Date.parse(row.opens_at) > now || version(row) !== key)
        confirmed.delete(id)
    }
    // A new recipient list can withdraw a row before its first receipt comes back.
    for (const [notify, displayed] of listeners) {
      const changed = displayed.some(previous => {
        const row = current.get(previous.id)
        return !row || version(row) !== version(previous) || row.status !== previous.status
      })
      if (changed) notify({ rows })
    }
    return rows
  }

  const rejected = (resource: Resource, id?: string) => (cause: unknown): never => {
    if (deliveryDenied(cause, resource)) {
      if (id) confirmed.delete(id)
      else confirmed.clear()
      // A pending receipt may not have populated the cache yet.
      for (const notify of listeners.keys()) notify({ id, denial: cause })
    } else if (resource === 'receipt' && id && cause instanceof ApiError &&
        cause.status === 404 && cause.code === 'NO_SUBMISSION' && confirmed.delete(id)) {
      for (const notify of listeners.keys()) notify({ id })
    }
    throw cause
  }

  const catalog = {
    has: (row: Delivery) => confirmed.get(row.id) === version(row),
    confirm: (row: Delivery) => { confirmed.set(row.id, version(row)) },
    clear: () => confirmed.clear(),
    subscribe(rows: Delivery[], listener: Listener) {
      listeners.set(listener, rows)
      return () => { listeners.delete(listener) }
    },
  }

  return { catalog, retain, rejected, reset() { confirmed.clear(); listeners.clear() } }
}

export type SubmissionHistory = ReturnType<typeof submissionHistory>['catalog']
