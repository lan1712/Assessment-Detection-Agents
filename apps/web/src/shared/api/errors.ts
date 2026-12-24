export class ApiError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string, readonly retryAfterMs?: number,
    readonly requestId?: string, readonly batchId?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

// Reads can be retried. Mutations need operation-specific recovery instead.
export function readError(cause: unknown) {
  if (cause instanceof ApiError) {
    if (cause.status === 401) return 'Your session has expired. Sign in again.'
    if (cause.status === 403) return 'You do not have permission to view this information.'
    if (cause.status === 404) return 'This item is no longer available. Refresh the list.'
    if (cause.status === 429) {
      const seconds = Math.ceil((cause.retryAfterMs ?? 0) / 1000)
      return seconds > 0 ? 'Too many requests. Try again in ' + seconds + ' seconds.' : 'Too many requests. Try again later.'
    }
    if (cause.code === 'INVALID_RESPONSE') return 'The server returned an unexpected response. Refresh to check again.'
    if (cause.status === 501) return 'This feature is not available on this server yet.'
    if (cause.status === 504 || cause.code === 'REQUEST_TIMEOUT') return 'The request timed out. Try again.'
    if (cause.status >= 500) return 'The service is temporarily unavailable. Try again later.'
  }
  return 'Could not load this information. Check your connection and try again.'
}

// Older Workers can return the same 403/404 as a restricted or missing resource.
export function readbackError(cause: unknown, resource: 'receipt' | 'revision') {
  if (cause instanceof ApiError) {
    if (cause.status === 409 && cause.code === 'NOT_OPEN') return 'This assignment is not open yet.'
    if ([403, 404, 405, 409, 501].includes(cause.status)) {
      return resource === 'receipt'
        ? 'We could not verify access to this assignment and its submission receipt. Refresh your assignment list or contact your lecturer.'
        : 'This revision could not be opened. Refresh the assignment list or check with the administrator if the issue persists.'
    }
  }
  return readError(cause)
}

export function getErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.') {
  return error instanceof Error ? error.message : fallback
}
