type Reader = (result: Promise<unknown>) => void
type WatchMode = 'confirmed' | 'unconfirmed' | 'both'
type Watcher = { reload: () => void; mode: WatchMode }
type Flight = { controller: AbortController; readers: Set<Reader> }

// One instance per authenticated client. Only unfinished GETs are shared.
export function pendingReads(load: (path: string, signal: AbortSignal) => Promise<unknown>) {
  const active = new Map<string, Flight>()
  const watchers = new Map<string, Set<Watcher>>()

  function watch(path: string, reload: () => void, mode: WatchMode = 'confirmed') {
    const listeners = watchers.get(path) ?? new Set<Watcher>()
    const listener = { reload, mode }
    listeners.add(listener)
    watchers.set(path, listeners)
    return () => {
      listeners.delete(listener)
      if (!listeners.size && watchers.get(path) === listeners) watchers.delete(path)
    }
  }

  function start(path: string, readers: Set<Reader>) {
    const controller = new AbortController()
    const flight = { controller, readers }
    active.set(path, flight)
    function finish(result: Promise<unknown>) {
      if (active.get(path) !== flight) return
      active.delete(path)
      for (const accept of readers) accept(result)
    }
    const result = load(path, controller.signal)
    void result.then(() => finish(result), () => finish(result))
    return flight
  }

  function get<T>(path: string, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason)
    const { readers } = active.get(path) ?? start(path, new Set())
    return new Promise<T>((resolve, reject) => {
      function accept(result: Promise<unknown>) {
        signal?.removeEventListener('abort', leave)
        resolve(result as Promise<T>)
      }
      function leave() {
        readers.delete(accept)
        reject(signal?.reason)
        const current = active.get(path)
        if (!readers.size && current?.readers === readers) {
          active.delete(path)
          current.controller.abort()
        }
      }
      readers.add(accept)
      signal?.addEventListener('abort', leave, { once: true })
    })
  }

  // An overlapping write made the old read obsolete. Keep its live subscribers.
  function replacePending(path: string) {
    const current = active.get(path)
    if (!current) return false
    current.controller.abort()
    start(path, current.readers)
    return true
  }

  function refresh(path: string, reason: 'confirmed' | 'unconfirmed') {
    if (replacePending(path)) return
    watchers.get(path)?.forEach(({ reload, mode }) => {
      if (mode === 'both' || mode === reason) reload()
    })
  }

  function invalidate(...paths: string[]) {
    for (const path of paths) refresh(path, 'confirmed')
  }

  function recheck(path: string) {
    refresh(path, 'unconfirmed')
  }

  function cancelReads() {
    for (const flight of active.values()) {
      flight.controller.abort()
      for (const accept of flight.readers) accept(Promise.reject(flight.controller.signal.reason))
    }
    active.clear()
    watchers.clear()
  }

  return { get, invalidate, recheck, replacePending, cancelReads, watch }
}
