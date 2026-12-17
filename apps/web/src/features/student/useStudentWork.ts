import { findAssignments, pageOf, useListQuery } from '../../shared/assignmentSearch.tsx'
import { resultFilters, resultGroup } from './studentOverview.ts'
import { useEffect, useMemo, useState } from 'react'
import { listAllAssignments } from './assignments/assignment.api.ts'
import { upcomingAssignments } from './assignments/assignmentPresentation.ts'
import type { StudentAssignmentSummary } from './assignments/assignment.types.ts'
import { loadStudentResultRows, type StudentResultRow } from './results/studentResultsPresentation.ts'
import { checkedSubmission } from './submissions/submission.api.ts'
import { useAuth } from '../auth/useAuth.ts'

const batchSize = 12

export function useStudentWork(view: 'dashboard' | 'assignments' | 'results' = 'dashboard', enabled = true) {
  const size = view === 'dashboard' ? 0 : view === 'results' ? 8 : 12
  const query = useListQuery(resultFilters, view === 'assignments')
  const { requested, search, order, status, language } = query
  const { mode, accessToken, user } = useAuth()
  const token = enabled && mode === 'api' ? accessToken : null
  const [items, setItems] = useState<StudentAssignmentSummary[]>([])
  const [rows, setRows] = useState<StudentResultRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const [now, setNow] = useState(Date.now)
  const [batch, setBatch] = useState<StudentAssignmentSummary[]>([])

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    const { signal } = controller
    setLoading(true)
    setError(null)
    setRows([])
    setBatch([])
    void listAllAssignments(token, signal).then(list => {
      if (signal.aborted) return
      const soon = view === 'dashboard' ? upcomingAssignments(list, Date.now()).slice(0, 5) : []
      const ordered = [...soon, ...list.filter(item => !soon.includes(item))]
      setItems(ordered)
      if (!size) setBatch(ordered.slice(0, batchSize))
      setLoading(false)
    }).catch(cause => {
      if (!signal.aborted) { setError(cause instanceof Error ? cause.message : 'Could not load assignments.'); setLoading(false) }
    })
    const clock = setInterval(() => setNow(Date.now()), 30000)
    return () => { controller.abort(); clearInterval(clock) }
  }, [token, revision, size, view])

  const selection = useMemo(() => {
    const checked = new Map(rows.map(row => [row.assignment.id, row]))
    const candidates = size ? findAssignments(items, search, order).filter(item => language === 'All' || item.language === language) : []
    const matches = status === 'All' ? candidates : candidates.filter(item => {
      const row = checked.get(item.id)
      return row && resultGroup(row) === status
    })
    const page = pageOf(matches, requested, size || 1)
    // Only a submission filter needs statuses beyond the visible page.
    const scope = status === 'All' ? page.items : candidates
    const missing = scope.filter(item => !checked.has(item.id))
    return { page, checked, missing, unavailable: scope.filter(item => checked.get(item.id)?.submissionError).length }
  }, [rows, items, size, status, language, requested, search, order])
  const pending = batch.length ? batch : selection.missing
  const nextIds = JSON.stringify(pending.slice(0, batchSize).map(item => item.id))
  useEffect(() => {
    if (!token || error || loading || nextIds === '[]') return
    const ids = new Set<string>(JSON.parse(nextIds))
    const targets = items.filter(item => ids.has(item.id))
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(() => {
      void loadStudentResultRows(targets, item => checkedSubmission(token, item.id, signal, user?.id), signal).then(next => {
        if (signal.aborted) return
        setRows(current => {
          const updates = new Map(current.map(row => [row.assignment.id, row]))
          for (const row of next) updates.set(row.assignment.id, row)
          return [...updates.values()]
        })
        setBatch([])
      }).catch(cause => {
        if (signal.aborted) return
        controller.abort()
        setError(cause instanceof Error ? cause.message : 'Could not check submission status.')
        setBatch([])
      })
    }, size && search ? 200 : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [token, nextIds, items, error, loading, user?.id, size, search, revision])

  return {
    token, loading, error, items, rows, setRows, now, busy: pending.length > 0, query, ...selection,
    refresh: () => setRevision(value => value + 1),
    retry: (item: StudentAssignmentSummary) => setBatch([item]),
    more: () => {
      const checked = new Set(rows.map(row => row.assignment.id))
      setBatch(items.filter(item => !checked.has(item.id)).slice(0, batchSize))
    },
  }
}
