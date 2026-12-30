import { useEffect, useRef, useState } from 'react'
import type { V2Client } from '../../../app/workspace.ts'
import { ApiError, readError } from '../../../shared/api/errors.ts'
import type { BatchProgress, Delivery, JobPage } from '../../../shared/api/v2/types.ts'
import { usePageActivity } from '../../../shared/usePageActivity.ts'
import type { nextJobQuery } from './jobPresentation.ts'

type Query = ReturnType<typeof nextJobQuery>
type Kind = 'manual' | 'poll' | 'batch'
type Snapshot = {
  query: Query
  page: JobPage
  updated: number
  batch?: BatchProgress
  checked: number
  round: number
  unchanged: number
}
const batchInterval = 30_000
const maxRounds = 10

// A blocked batch can still contain active work. A page of successes says
// nothing about other pages. Never count jobs as submissions.
function nextRead(data: Snapshot) {
  const { page, batch, query, unchanged, updated, checked } = data
  if (!batch || query.cursors.length) return
  const active = page.items.filter(item => item.state === 'RUNNING' || item.state === 'QUEUED')
  const grading = batch.status === 'GRADING'
  if (!active.length && !grading) return
  const due = checked + batchInterval
  const state = query.filters.state
  if (!active.length && state && state !== 'RUNNING' && state !== 'QUEUED')
    return { at: due, kind: 'poll' as const }
  const delay = [5000, 10000, 20000, 30000][Math.min(3, unchanged)]
  const retry = active.length ? Math.min(...active.map(item =>
    item.recovery_action === 'AUTO_RETRY' ? Date.parse(item.next_retry_at) : 0)) : 0
  const at = Math.max(updated + delay, retry)
  // Combine the batch check with the next page read unless every active
  // job has a later server-directed retry.
  return retry > due && grading
    ? { at: due, kind: 'batch' as const }
    : { at, kind: 'poll' as const }
}

// Mounted once per delivery. Filters invalidate the page, not the batch.
export function useJobMonitor(api: V2Client, row: Delivery, query: Query, inspecting: boolean, initiallyPaused = false) {
  const activity = usePageActivity()
  const frozen = row.status === 'GRADING' || row.status === 'COMPLETED'
  const [paused, setPaused] = useState(initiallyPaused)
  const [busy, setBusy] = useState(false)
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const latest = useRef<Snapshot | undefined>(undefined)
  const [error, setError] = useState('')
  const [cooldown, setCooldown] = useState(0)
  const [request, setRequest] = useState<{ query: Query; kind: Kind }>()
  const data = snapshot?.query === query ? snapshot : undefined
  const next = data && nextRead(data)
  const exhausted = !!data && data.round >= maxRounds
  const stopped = paused || exhausted || inspecting || activity !== 'active' || !!error || !!cooldown
  const reload = () => setRequest({ query, kind: 'manual' })

  useEffect(() => {
    if (!cooldown) return
    const timer = window.setTimeout(() => setCooldown(0), Math.max(0, cooldown - Date.now()))
    return () => window.clearTimeout(timer)
  }, [cooldown])

  // Only a scheduled timer queues background reads. Tab visibility changes
  // simply suspend this timer, so a quick tab switch does not duplicate a GET.
  useEffect(() => {
    if (!next || stopped || busy) return
    const timer = window.setTimeout(() => {
      if (document.hidden || !navigator.onLine) return
      setRequest({ query, kind: next.kind })
    }, Math.max(0, next.at - Date.now()))
    return () => window.clearTimeout(timer)
  }, [query, stopped, busy, next?.at, next?.kind])

  const offline = activity === 'offline'
  const enabled = activity === 'active' && !cooldown && !inspecting
  // Record even failed intents. Resuming and the end of a Retry-After
  // cooldown only enable new intents, never replay a settled request.
  const settled = useRef<{ query: Query; request: typeof request } | undefined>(undefined)
  useEffect(() => {
    if (!enabled) {
      setBusy(false)
      return
    }
    if (settled.current?.query === query && settled.current.request === request) return
    let mounted = true
    const before = latest.current
    const same = before?.query === query
    const kind = request?.query === query ? request.kind : undefined
    const automatic = same && (kind === 'poll' || kind === 'batch')
    const controller = new AbortController()
    const { signal } = controller
    const id = row.id
    async function read() {
      setBusy(true)
      setError('')
      try {
        const checkBatch = frozen && (!before?.batch || kind === 'manual' || kind === 'batch' ||
          Date.now() - before.checked >= batchInterval)
        const [page, initialBatch] = await Promise.all([
          automatic && kind === 'batch' ? before.page : api.listJobs(id,
            { ...query.filters, limit: 8, cursor: query.cursors.at(-1) }, signal),
          checkBatch ? api.getBatch(id, signal) : before?.batch,
        ])
        if (signal.aborted) return
        let batch = initialBatch
        const hasWork = (list: JobPage) => list.items.some(job => job.state === 'QUEUED' || job.state === 'RUNNING')
        const finishing = automatic && !checkBatch && hasWork(before.page) && !hasWork(page)
        if (finishing) batch = await api.getBatch(id, signal)
        if (signal.aborted) return
        if (batch && (batch.batch.delivery_id !== id || batch.published > batch.batch.accepted_count ||
            batch.blocked > batch.batch.accepted_count))
          throw new ApiError('Invalid batch', 502, 'INVALID_RESPONSE')
        const now = Date.now()
        const unchanged = automatic && JSON.stringify(before.page) === JSON.stringify(page) &&
          JSON.stringify(before.batch) === JSON.stringify(batch)
        const result: Snapshot = {
          query, page, batch, updated: page === before?.page ? before.updated : now,
          checked: checkBatch || finishing ? now : before?.checked ?? 0,
          round: automatic ? before.round + 1 : 0,
          unchanged: unchanged ? before.unchanged + 1 : 0,
        }
        latest.current = result
        setSnapshot(result)
      } catch (cause) {
        if (signal.aborted) return
        controller.abort()
        if (cause instanceof ApiError && [401, 403, 404].includes(cause.status)) {
          latest.current = undefined
          setSnapshot(undefined)
        }
        if (cause instanceof ApiError && cause.status === 429)
          setCooldown(Date.now() + Math.max(1000, cause.retryAfterMs || 30000))
        setError(cause instanceof ApiError && cause.status === 404 && frozen
          ? 'The grading batch is unavailable. Refresh deliveries to check the schedule.' : readError(cause))
      } finally {
        if (mounted) {
          settled.current = { query, request }
          setBusy(false)
        }
      }
    }
    void read()
    return () => { mounted = false; controller.abort() }
  }, [api, row.id, frozen, query, request, enabled])

  return {
    data, error, busy, offline, reload, limited: !!cooldown, automatic: !!next && !stopped,
    canPause: !!next, paused: paused || exhausted,
    toggle() {
      if (exhausted) reload()
      setPaused(!paused && !exhausted)
    },
  }
}
