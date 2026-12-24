import type { V2Client } from '../../../app/workspace.ts'
import { ApiError } from '../../../shared/api/errors.ts'

type Reads = Pick<V2Client, 'myDeliveries' | 'openAssignment' | 'myResult'>

// Retry only the failed access read. Never replay a write or infer a missing receipt.
async function readAccess<T>(read: () => Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  try { return await read() }
  catch (error) {
    signal.throwIfAborted()
    const transient = error instanceof TypeError || (error instanceof ApiError &&
      [502, 503, 504].includes(error.status) && error.code !== 'INVALID_RESPONSE' &&
      error.code !== 'REQUEST_TIMEOUT' && error.retryAfterMs === undefined)
    if (!transient) throw error
    await new Promise<void>((resolve, reject) => {
      const cancel = () => { clearTimeout(timer); reject(signal.reason) }
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', cancel)
        resolve()
      }, 350)
      signal.addEventListener('abort', cancel, { once: true })
    })
    signal.throwIfAborted()
    return read()
  }
}

export async function loadSubmission(api: Reads, id: string, signal: AbortSignal) {
  const list = await readAccess(() => api.myDeliveries(signal), signal)
  const row = list.find(item => item.id === id)
  if (!row) throw new ApiError('', 403)
  if (row.status === 'SCHEDULED') throw new ApiError('', 409, 'NOT_OPEN')
  const problem = await readAccess(() => api.openAssignment(id, signal), signal)
  signal.throwIfAborted()
  const submitted = await api.myResult(id, signal).then(() => true, error => {
    signal.throwIfAborted()
    if (error instanceof ApiError && error.status === 404 && error.code === 'NOT_FOUND') return false
    // Only show a read-only draft after membership and problem access were verified.
    if (!(error instanceof ApiError) || error.status >= 500) return undefined
    throw error
  })
  return { row, problem, submitted }
}
