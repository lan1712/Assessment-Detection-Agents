import { useCallback, useEffect, useState } from 'react'
import type { V2Client } from '../../../app/workspace.ts'
import { ApiError, readError } from '../../../shared/api/errors.ts'
import { usePageActivity } from '../../../shared/usePageActivity.ts'
import { createCatalog, nextChange, type Catalog } from './catalog.ts'
import { readCatalogPage, type Results, type Selection } from './catalogPage.ts'

type Loaded = { api: V2Client; version: number; data: Catalog }
type Failure = { message: string; retryAt?: number }

// Preserve only the server's wait deadline across unmounts, scoped to this client.
const retryAfter = new WeakMap<V2Client, number>()

export function useStudentCatalog(api: V2Client, selection: Selection) {
  const activity = usePageActivity()
  const [version, bump] = useState(0)
  const [loaded, setLoaded] = useState<Loaded>()
  const [result, setResult] = useState<{ data: Catalog; selection: Selection; value: Results }>()
  const [failure, setFailure] = useState<Failure>()
  const [previous, setPrevious] = useState(selection)
  const data = loaded?.api === api && loaded.version === version ? loaded.data : undefined
  const refresh = useCallback(() => {
    if ((retryAfter.get(api) ?? 0) > Date.now()) return
    setFailure(undefined)
    setResult(undefined)
    bump(n => n + 1)
  }, [api])
  // Expire on a new intent, never poll an idle catalog.
  if (previous !== selection) {
    setPrevious(selection)
    if (data && !failure && Date.now() >= data.now + 15_000) refresh()
  }

  function fail(cause: unknown) {
    const delay = cause instanceof ApiError && cause.status === 429 ? cause.retryAfterMs : undefined
    const retryAt = delay ? Date.now() + delay : undefined
    if (retryAt) retryAfter.set(api, retryAt)
    setFailure({ message: readError(cause), retryAt })
    setLoaded(undefined)
    setResult(undefined)
  }
  useEffect(() => {
    if (!failure?.retryAt) return
    const timer = window.setTimeout(() => setFailure({ message: 'Refresh to try again.' }),
      Math.min(2147483647, Math.max(0, failure.retryAt - Date.now())))
    return () => window.clearTimeout(timer)
  }, [failure])

  useEffect(() => api.onStudentCatalogChange(refresh), [api, refresh])
  useEffect(() => api.onStudentSubmitted(id => {
    // An in-flight GET is already replaced by the client. Only patch completed rows.
    if (data?.submitted.has(id)) {
      data.submitted.set(id, true)
      setLoaded({ api, version, data: { ...data } })
    }
  }), [api, data, version])
  useEffect(() => {
    setLoaded(undefined)
    setResult(undefined)
    if (activity !== 'active') return
    const now = Date.now()
    const until = retryAfter.get(api)
    if (until && until > now) {
      const seconds = Math.ceil((until - now) / 1000)
      setFailure({ message: 'Too many requests. Try again in ' + seconds + ' seconds.', retryAt: until })
      return
    }
    retryAfter.delete(api)
    const controller = new AbortController()
    const { signal } = controller
    setFailure(undefined)
    void api.myDeliveries(signal).then(rows => {
      if (!signal.aborted) setLoaded({ api, version, data: createCatalog(rows, now) })
    }).catch(cause => { if (!signal.aborted) fail(cause) })
    return () => controller.abort()
  }, [api, activity, version])

  useEffect(() => {
    if (!data || activity !== 'active') return
    const next = nextChange(data.sorted, data.now)
    if (next === undefined) return
    const timer = window.setTimeout(refresh, Math.max(0, Math.min(2147483647, next - Date.now() + 1)))
    return () => window.clearTimeout(timer)
  }, [data, activity, refresh])

  useEffect(() => {
    if (!data || activity !== 'active') return
    const controller = new AbortController()
    const { signal } = controller
    let current = true
    void readCatalogPage(api, data, selection, signal, value => {
      if (current) setResult({ data, selection, value })
    }).catch(cause => {
      if (current) {
        controller.abort()
        fail(cause)
      }
    })
    return () => {
      current = false
      // Let the next screen subscribe to an overlapping GET in the same React commit.
      queueMicrotask(() => controller.abort())
    }
  }, [api, data, selection, activity])

  return {
    data, activity, refresh, failure,
    result: data && result?.data === data && result.selection === selection ? result.value : undefined,
  }
}
