import { useCallback, useEffect, useState } from 'react'
import { readError } from '../../../shared/api/errors.ts'

type Read<T> = (signal: AbortSignal) => Promise<T>
type Snapshot<T> = {
  read: Read<T>
  version: number
  until: number
  value?: T
  error?: string
}

function catalogueExpiry(_rows: unknown, now: number) {
  return now + 30_000
}

// Only the mounted selector owns these rows. A view change can expire a
// completed list, but must not interrupt an identical request still in flight.
export function useSelectorList<T>(read: Read<T>, view: string, expiry: (rows: T, now: number) => number = catalogueExpiry) {
  const [snapshot, setSnapshot] = useState<Snapshot<T>>()
  const [previousView, setPreviousView] = useState(view)
  const [version, bump] = useState(0)
  const reload = useCallback(() => bump(n => n + 1), [])
  const current = snapshot && snapshot.read === read && snapshot.version === version ? snapshot : undefined
  if (view !== previousView) {
    setPreviousView(view)
    if (current && Date.now() >= current.until) reload()
  }

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const started = Date.now()
    void read(signal).then(value => {
      if (!signal.aborted) setSnapshot({ read, version, value, until: expiry(value, started) })
    }).catch(cause => {
      if (!signal.aborted) setSnapshot({ read, version, error: readError(cause), until: 0 })
    })
    return () => controller.abort()
  }, [read, version, expiry])

  return { value: current?.value, error: current?.error, reload }
}
