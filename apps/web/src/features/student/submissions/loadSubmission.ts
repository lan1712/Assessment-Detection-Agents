import type { Delivery } from '../../../shared/api/v2/types.ts'
import { canSubmit } from './solution.ts'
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

function findDelivery(list: Delivery[], id: string) {
  const matches = list.filter(item => item.id === id)
  if (matches.length !== 1) throw new ApiError('', 403, 'ACCESS_UNVERIFIED')
  return matches[0]
}

// A missing receipt (NO_SUBMISSION) is handled only at the receipt endpoint.
export function accessLost(cause: ApiError, readingRun = false) {
  if (cause.status === 401) return cause.code !== 'SESSION_RENEWED'
  if (cause.status === 403) return cause.code !== 'RUN_TEST_SCOPE_DENIED'
  // A missing run does not imply that the assignment itself was withdrawn.
  if (cause.status === 404) return !readingRun
  return cause.code === 'ASSIGNMENT_CHANGED' || cause.code === 'NOT_OPEN'
}

export async function loadSubmission(api: Reads, id: string, signal: AbortSignal) {
  const list = await readAccess(() => api.myDeliveries(signal), signal)
  const row = findDelivery(list, id)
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

// The catalog is only a preview. Recheck server access and the one-submission
// rule after confirmation, before constructing or sending the upload.
export async function verifySubmission(api: Pick<Reads, 'myDeliveries' | 'mySubmission'>,
  previous: Delivery, signal: AbortSignal) {
  const deliveries = await api.myDeliveries(signal)
  signal.throwIfAborted()
  const row = findDelivery(deliveries, previous.id)
  if (row.revision_id !== previous.revision_id || row.class_id !== previous.class_id)
    throw new ApiError('', 409, 'ASSIGNMENT_CHANGED')
  if (row.status === 'SCHEDULED') throw new ApiError('', 409, 'NOT_OPEN')
  if (!canSubmit(row, Date.now())) throw new ApiError('', 409, 'WINDOW_CLOSED')
  try {
    const receipt = await api.mySubmission(row.id, signal)
    signal.throwIfAborted()
    return receipt
  } catch (error) {
    signal.throwIfAborted()
    if (!(error instanceof ApiError && error.status === 404 && error.code === 'NO_SUBMISSION')) throw error
    if (!canSubmit(row, Date.now())) throw new ApiError('', 409, 'WINDOW_CLOSED')
  }
}
