export type PollState = 'idle' | 'refreshing' | 'stale' | 'paused' | 'offline'

// Only one timer or request can own the next read. A null delay is manual-only.
export function startPolling<T>(
  delay: number | null,
  read: (signal: AbortSignal) => Promise<T>,
  accept: (value: T) => void,
  report: (state: PollState) => void,
  page: Document = document,
  network: Window = window,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let current: AbortController | undefined
  let stopped = false
  let failures = 0
  let retryAt = 0
  const available = () => !page.hidden && network.navigator.onLine

  function cancel() {
    clearTimeout(timer)
    current?.abort()
    current = undefined
  }

  function schedule(wait: number) {
    clearTimeout(timer)
    timer = setTimeout(() => void run(), Math.min(wait, 2147483647))
  }

  async function run(manual = false) {
    if (stopped || current || !available()) return
    if (manual) failures = 0
    if (failures >= 3 || (!manual && delay === null)) return
    clearTimeout(timer)
    if (retryAt > Date.now()) {
      timer = setTimeout(() => void run(manual), Math.min(retryAt - Date.now(), 2147483647))
      return
    }
    const controller = new AbortController()
    current = controller
    report('refreshing')
    const timeout = setTimeout(() => controller.abort(), 15000)
    try {
      const value = await read(controller.signal)
      controller.signal.throwIfAborted()
      if (current !== controller) return
      failures = 0
      accept(value)
      report('idle')
    } catch (error) {
      if (current !== controller) return
      const { status, retryAfterMs } = (error ?? {}) as { status?: number; retryAfterMs?: number }
      failures = status && [401, 403, 404].includes(status) ? 3 : failures + 1
      retryAt = Date.now() + (retryAfterMs ?? 0)
      report(failures >= 3 || delay === null ? 'paused' : 'stale')
    } finally {
      clearTimeout(timeout)
      if (current === controller) {
        current = undefined
        if (delay !== null && failures < 3) schedule(Math.max(delay, retryAt - Date.now()))
      }
    }
  }

  function sync() {
    if (!available()) {
      cancel()
      report('offline')
    } else {
      if (failures >= 3 || (delay === null && failures)) report('paused')
      else if (delay === null) report('idle')
      else if (!current) {
        if (retryAt > Date.now()) report('stale')
        void run()
      }
    }
  }

  page.addEventListener('visibilitychange', sync)
  network.addEventListener('online', sync)
  network.addEventListener('offline', sync)
  if (!available()) report('offline')
  else if (delay !== null) schedule(delay)
  return {
    refresh: () => void run(true),
    stop() {
      stopped = true
      cancel()
      page.removeEventListener('visibilitychange', sync)
      network.removeEventListener('online', sync)
      network.removeEventListener('offline', sync)
    },
  }
}
