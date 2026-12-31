import { useCallback, useEffect, useRef, useState } from 'react'
import type { V2Client } from '../../../app/workspace.ts'
import type { BatchProgress, Delivery, GradebookRow } from '../../../shared/api/v2/types.ts'
import { ApiError, readError } from '../../../shared/api/errors.ts'
import { usePageActivity } from '../../../shared/usePageActivity.ts'
import { needsPoll } from './grading.ts'

const maxReads = 1 + 20

export type GradebookGuard = {
  warning?: string
  fail: (message: string) => void
  blocked: string
  canWrite: () => boolean
}

type Snapshot = { rows: GradebookRow[]; progress?: BatchProgress; paused: boolean }
type ReadFailure = { kind: 'unverified-batch' } | { kind: 'read'; message: string }

class BatchNotFound extends Error {}

function readBatch(api: V2Client, row: Delivery, signal: AbortSignal) {
  if (row.status !== 'GRADING' && row.status !== 'COMPLETED') return
  // Only this resource's 404 means an expected batch could not be verified.
  return api.getBatch(row.id, signal).catch(cause => {
    if (cause instanceof ApiError && cause.status === 404) throw new BatchNotFound()
    throw cause
  })
}

// The caller keys the board by delivery. Filters and page changes are local to the view.
export function useGradebook(api: V2Client, row: Delivery) {
  const activity = usePageActivity()
  const [data, setData] = useState<Snapshot>()
  const [verification, setVerification] = useState<'checking' | 'polling' | 'ready' | 'paused'>('checking')
  // A button may still dispatch before React has painted the disabled state.
  const verified = useRef<Snapshot | undefined>(undefined)
  const canWrite = useCallback(() => !!data && verified.current === data &&
    !document.hidden && navigator.onLine, [data])
  const [error, setError] = useState<ReadFailure>()
  const [version, bump] = useState(0)
  // One initial read and at most 20 follow-ups, including tab and network resumes.
  const readsLeft = useRef(maxReads)
  const reload = useCallback(() => {
    verified.current = undefined
    readsLeft.current = maxReads
    setVerification('checking')
    setData(undefined)
    setError(undefined)
    bump(n => n + 1)
  }, [])
  useEffect(() => api.onGradebookChange(row.id, reload), [api, row.id, reload])
  useEffect(() => {
    if (activity !== 'active') {
      setVerification('checking')
      return
    }
    if (!readsLeft.current) {
      // The final request can be aborted by tab suspension after it used the last slot.
      setVerification('paused')
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    let timer: number | undefined
    async function read(poll = false) {
      if (signal.aborted || !readsLeft.current) return
      verified.current = undefined
      setVerification(poll ? 'polling' : 'checking')
      readsLeft.current--
      try {
        const [rows, progress] = await Promise.all([
          api.gradebook(row.id, signal), readBatch(api, row, signal),
        ])
        if (signal.aborted) return
        if (progress && progress.batch.delivery_id !== row.id) throw new Error()
        if (new Set(rows.map(r => r.submission_id)).size !== rows.length) throw new Error()
        const pending = !!progress && needsPoll(progress.status, rows)
        setError(undefined)
        const next = { rows, progress, paused: pending && !readsLeft.current }
        verified.current = next
        setData(next)
        setVerification('ready')
        if (pending && readsLeft.current) timer = window.setTimeout(() => void read(true), 3000)
      } catch (cause) {
        if (!signal.aborted) {
          controller.abort()
          setError(cause instanceof BatchNotFound
            ? { kind: 'unverified-batch' }
            : { kind: 'read', message: readError(cause) })
        }
      }
    }
    void read()
    return () => {
      verified.current = undefined
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [api, row.id, row.status, activity, version])
  const blocked = activity === 'offline' ? 'Offline. Reconnect to verify the gradebook.'
    : verification === 'paused' ? 'Automatic updates paused. Refresh the gradebook to continue.'
    : activity !== 'active' || verification !== 'ready' ? 'Checking the latest gradebook…' : ''
  const paused = verification === 'paused' || !!data?.paused
  // A routine poll still locks writes, but should not repeatedly announce a receipt.
  const polling = activity === 'active' && verification === 'polling'
  return { data, error, reload, activity, blocked, canWrite, paused, polling }
}
