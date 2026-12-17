import { useEffect, useState } from 'react'
import { listAllAssignments } from './assignments/assignment.api.ts'
import { upcomingAssignments } from './assignments/assignmentPresentation.ts'
import type { StudentAssignmentSummary } from './assignments/assignment.types.ts'
import { loadStudentResultRows, type StudentResultRow } from './results/studentResultsPresentation.ts'
import { checkedSubmission } from './submissions/submission.api.ts'
import { useAuth } from '../auth/useAuth.ts'

const batchSize = 12

export function useStudentWork() {
  const { mode, accessToken, user } = useAuth()
  const token = mode === 'api' ? accessToken : null
  const [items, setItems] = useState<StudentAssignmentSummary[]>([])
  const [rows, setRows] = useState<StudentResultRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState(0)
  const [now, setNow] = useState(Date.now)
  const [batch, setBatch] = useState<StudentAssignmentSummary[]>([])

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    const { signal } = controller
    setLoading(true)
    setError(false)
    setRows([])
    setBatch([])
    void listAllAssignments(token, signal).then(list => {
      if (signal.aborted) return
      const soon = upcomingAssignments(list, Date.now()).slice(0, 5)
      const ordered = [...soon, ...list.filter(item => !soon.includes(item))]
      setItems(ordered)
      setBatch(ordered.slice(0, batchSize))
      setLoading(false)
    }).catch(() => {
      if (!signal.aborted) { setError(true); setLoading(false) }
    })
    const clock = setInterval(() => setNow(Date.now()), 30000)
    return () => { controller.abort(); clearInterval(clock) }
  }, [token, revision])

  useEffect(() => {
    if (!token || !batch.length) return
    const controller = new AbortController()
    const { signal } = controller
    void loadStudentResultRows(batch, item => checkedSubmission(token, item.id, signal, user?.id), signal).then(next => {
      if (signal.aborted) return
      setRows(current => {
        const updates = new Map(current.map(row => [row.assignment.id, row]))
        for (const row of next) updates.set(row.assignment.id, row)
        return [...updates.values()]
      })
      setBatch([])
    }).catch(() => {
      if (!signal.aborted) { setError(true); setBatch([]) }
    })
    return () => controller.abort()
  }, [token, batch, user?.id])

  return {
    token, loading, error, items, rows, now, busy: batch.length > 0,
    refresh: () => setRevision(value => value + 1),
    retry: (item: StudentAssignmentSummary) => setBatch([item]),
    more: () => {
      const checked = new Set(rows.map(row => row.assignment.id))
      setBatch(items.filter(item => !checked.has(item.id)).slice(0, batchSize))
    },
  }
}
