import type { V2Client } from '../../../app/workspace.ts'
import { ApiError, readbackError } from '../../../shared/api/errors.ts'

type Reads = Pick<V2Client, 'myDeliveries' | 'openAssignment' | 'mySubmission'>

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
  try {
    const receipt = await api.mySubmission(id, signal)
    signal.throwIfAborted()
    return { row, problem, submitted: true, receipt }
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof ApiError && error.status === 404 && error.code === 'NO_SUBMISSION')
      return { row, problem, submitted: false }
    // Keep a verified draft available for copying, but never offer a second submit.
    if (!(error instanceof ApiError) || error.status >= 500)
      return { row, problem, submitted: undefined, warning: readbackError(error, 'receipt') }
    throw error
  }
}
