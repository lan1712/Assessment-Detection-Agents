import { useCallback, useEffect, useRef, useState } from 'react'
import type { V2Client } from '../../../app/workspace.ts'
import type { BatchProgress, Delivery, GradebookRow } from '../../../shared/api/v2/types.ts'
import { readError } from '../../../shared/api/errors.ts'
import { usePageActivity } from '../../../shared/usePageActivity.ts'
import { needsPoll } from './grading.ts'

const maxReads = 1 + 20

type Snapshot = { rows: GradebookRow[]; progress?: BatchProgress; paused: boolean }

// The caller keys the board by delivery. Filters and page changes are local to the view.
export function useGradebook(api: V2Client, row: Delivery) {
  const activity = usePageActivity()
  const [data, setData] = useState<Snapshot>()
  const [error, setError] = useState('')
  const [version, bump] = useState(0)
  // One initial read and at most 20 follow-ups, including tab and network resumes.
  const readsLeft = useRef(maxReads)
  const reload = useCallback(() => {
    readsLeft.current = maxReads
    setData(undefined)
    setError('')
    bump(n => n + 1)
  }, [])
  useEffect(() => api.onGradebookChange(row.id, reload), [api, row.id, reload])
  useEffect(() => {
    if (activity !== 'active') return
    if (!readsLeft.current) {
      // The final request can be aborted by tab suspension after it used the last slot.
      setData(current => current && !current.paused ? { ...current, paused: true } : current)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    let timer: number | undefined
    async function read() {
      if (signal.aborted || !readsLeft.current) return
      readsLeft.current--
      try {
        const frozen = row.status === 'GRADING' || row.status === 'COMPLETED'
        const [rows, progress] = await Promise.all([api.gradebook(row.id, signal),
          frozen ? api.getBatch(row.id, signal) : undefined])
        if (signal.aborted) return
        if (progress && progress.batch.delivery_id !== row.id) throw new Error()
        if (new Set(rows.map(r => r.submission_id)).size !== rows.length) throw new Error()
        const pending = !!progress && needsPoll(progress.status, rows)
        setError('')
        setData({ rows, progress, paused: pending && !readsLeft.current })
        if (pending && readsLeft.current) timer = window.setTimeout(() => void read(), 3000)
      } catch (cause) {
        if (!signal.aborted) {
          controller.abort()
          setError(readError(cause))
        }
      }
    }
    void read()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [api, row.id, row.status, activity, version])
  return { data, error, reload, activity }
}
