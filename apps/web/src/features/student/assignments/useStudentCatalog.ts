import { useCallback, useEffect, useState } from 'react'
import type { V2Client } from '../../../app/workspace.ts'
import { ApiError, readError } from '../../../shared/api/errors.ts'
import { usePageActivity } from '../../../shared/usePageActivity.ts'
import { createCatalog, nextChange, type Catalog } from './catalog.ts'
import { readCatalogPage, type Results, type Selection } from './catalogPage.ts'

type Loaded = { api: V2Client; version: number; data: Catalog }
type Failure = { message: string; limited: boolean; retryAt?: number }

export function useStudentCatalog(api: V2Client, selection: Selection) {
  const activity = usePageActivity()
  const history = api.submissionHistory
  const [version, bump] = useState(0)
  const [loaded, setLoaded] = useState<Loaded>()
  const [result, setResult] = useState<{ data: Catalog; selection: Selection; value: Results }>()
  const [failure, setFailure] = useState<Failure>()
  const [previous, setPrevious] = useState(selection)
  const data = loaded?.api === api && loaded.version === version ? loaded.data : undefined
  const reload = useCallback(() => {
    setFailure(undefined)
    setResult(undefined)
    bump(n => n + 1)
  }, [])
  // Expire on a new intent, never poll an idle catalog.
  if (previous !== selection) {
    setPrevious(selection)
    if (failure?.limited || (data && !failure && Date.now() >= data.now + 15_000)) reload()
  }

  const fail = useCallback((cause: unknown) => {
    const limited = cause instanceof ApiError && cause.status === 429
    const delay = limited ? cause.retryAfterMs : undefined
    const retryAt = delay ? Date.now() + delay : undefined
    setFailure({ message: readError(cause), limited, retryAt })
    setLoaded(undefined)
    setResult(undefined)
  }, [])
  useEffect(() => {
    if (!failure?.retryAt) return
    const timer = window.setTimeout(() => setFailure({ message: 'Refresh to try again.', limited: true }),
      Math.min(2147483647, Math.max(0, failure.retryAt - Date.now())))
    return () => window.clearTimeout(timer)
  }, [failure])

  useEffect(() => api.onStudentCatalogChange(reload), [api, reload])
  useEffect(() => api.onStudentSubmitted(id => {
    // An in-flight GET is already replaced by the client. Only patch completed rows.
    if (data?.submitted.has(id)) {
      const row = data.sorted.find(item => item.id === id)
      if (!row) return
      data.confirm(row)
      setLoaded({ api, version, data: { ...data } })
    }
  }), [api, data, version])
  useEffect(() => {
    setLoaded(undefined)
    setResult(undefined)
    if (activity !== 'active') return
    const now = Date.now()
    const controller = new AbortController()
    const { signal } = controller
    setFailure(undefined)
    void api.myDeliveries(signal).then(rows => {
      if (signal.aborted) return
      const data = createCatalog(rows, now, history)
      setLoaded({ api, version, data })
    }).catch(cause => {
      if (!signal.aborted) {
        history?.clear()
        fail(cause)
      }
    })
    return () => controller.abort()
  }, [api, activity, version, history, fail])

  useEffect(() => {
    if (!data || activity !== 'active') return
    const next = nextChange(data.sorted, data.now)
    if (next === undefined) return
    const timer = window.setTimeout(reload, Math.max(0, Math.min(2147483647, next - Date.now() + 1)))
    return () => window.clearTimeout(timer)
  }, [data, activity, reload])

  useEffect(() => {
    if (!data || activity !== 'active') return
    const controller = new AbortController()
    const { signal } = controller
    let current = true
    const unsubscribe = history?.subscribe(data.sorted, change => {
      if (!current) return
      if ('id' in change && change.id && !data.sorted.some(row => row.id === change.id)) return
      current = false
      controller.abort()
      if ('rows' in change) {
        setLoaded({ api, version, data: createCatalog(change.rows, Date.now(), history) })
      } else if (change.denial) fail(change.denial)
      else reload()
    })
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
      unsubscribe?.()
      // Let the next screen subscribe to an overlapping GET in the same React commit.
      queueMicrotask(() => controller.abort())
    }
  }, [api, data, selection, activity, history, fail, reload, version])

  return {
    data, activity, failure,
    refresh() {
      history?.clear()
      reload()
    },
    result: data && result?.data === data && result.selection === selection ? result.value : undefined,
  }
}
