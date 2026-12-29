import { ApiError } from '../errors.ts'

// Distinguish a local wait from a fresh server response that must stop a scan.
export class ActiveRetryAfter extends ApiError {
  constructor(remaining: number) {
    super('Too many requests. Try again later.', 429, undefined, remaining)
  }
}

// Owned by one authenticated client. Never retain credentials, payloads or callbacks.
export function retryAfter() {
  let deadlines = new Map<string, number>()

  function remaining(request: string) {
    const until = deadlines.get(request)
    if (!until) return 0
    const delay = until - Date.now()
    if (delay > 0) return delay
    deadlines.delete(request)
    return 0
  }

  async function run<T>(request: string, send: () => Promise<T>, signal?: AbortSignal) {
    signal?.throwIfAborted()
    const delay = remaining(request)
    if (delay) throw new ActiveRetryAfter(delay)
    const session = deadlines
    try {
      return await send()
    } catch (cause) {
      if (session === deadlines && cause instanceof ApiError && cause.status === 429 && cause.retryAfterMs) {
        const now = Date.now()
        for (const [key, until] of deadlines) if (until <= now) deadlines.delete(key)
        deadlines.set(request, Math.max(deadlines.get(request) ?? 0, now + cause.retryAfterMs))
      }
      throw cause
    }
  }

  return { remaining, run, clear: () => { deadlines = new Map() } }
}
