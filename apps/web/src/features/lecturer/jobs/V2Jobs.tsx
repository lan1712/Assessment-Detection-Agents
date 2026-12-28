import { useEffect, useReducer, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { V2Client } from '../../../app/workspace.ts'
import type { JobPage } from '../../../shared/api/v2/types.ts'
import { Panel } from '../../../shared/components/Panel.tsx'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { readError } from '../../../shared/api/errors.ts'
import { JobStatusTable } from './JobStatusTable.tsx'
import { jobFilters, languages, nextJobQuery, stages, states, type ServerFilters } from './jobPresentation.ts'
import './job-monitor.css'

type Props = { api: V2Client; delivery: string; room: string }

export function V2Jobs({ api, delivery, room }: Props) {
  const [query, dispatch] = useReducer(nextJobQuery, { filters: {}, cursors: [] })
  const { filters, cursors } = query
  const [page, setPage] = useState<JobPage>()
  const [error, setError] = useState('')
  const [attempt, retry] = useReducer(n => n + 1, 0)
  const summary = useRef<HTMLSpanElement>(null)
  const focusSummary = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void api.listJobs(delivery, { ...filters, limit: 8, cursor: cursors.at(-1) }, signal).then(result => {
      if (!signal.aborted) setPage(result)
    }).catch(cause => { if (!signal.aborted) setError(readError(cause)) })
    return () => controller.abort()
  }, [api, delivery, query, attempt])
  useEffect(() => {
    if (page && focusSummary.current) {
      summary.current?.focus()
      focusSummary.current = false
    }
  }, [page])

  function move(action: Parameters<typeof nextJobQuery>[1]) {
    setPage(undefined)
    setError('')
    focusSummary.current = !('filters' in action)
    dispatch(action)
  }
  function filter(key: keyof ServerFilters, label: string, options: Record<string, string>) {
    return <label className="field">{label}
      <select aria-label={label} value={filters[key] ?? ''} onChange={e =>
        move({ filters: jobFilters({ ...filters, [key]: e.target.value }) })}>
        <option value="">All</option>
        {Object.entries(options).filter(([value]) => value !== 'AUTO_RETRY').map(([value, name]) =>
          <option key={value} value={value}>{value === 'QUEUED' ? 'Queued (includes auto-retry)' : name}</option>)}
      </select>
    </label>
  }
  const next = page?.next_cursor
  return <Panel title="Processing jobs" className="v2-jobs"
    description="Read-only job records from the demo server. Grading and similarity checks are simulated."
    action={<Link className="text-link" to={'/lecturer/gradebook?class=' + room + '&delivery=' + delivery}>Open gradebook</Link>}>
    <div className="v2-options">
      {filter('stage', 'Stage', stages)}
      {filter('state', 'Status', states)}
      {filter('language', 'Language', languages)}
    </div>
    <div className="job-filters">
      <button className="button button-secondary" disabled={!page && !error} onClick={() => move({ filters })}>Refresh jobs</button>
      {Object.keys(filters).length > 0 &&
        <button className="text-link" onClick={() => move({ filters: {} })}>Clear filters</button>}
      {page && <span ref={summary} tabIndex={-1} role="status">Page {cursors.length + 1} · {page.items.length} {page.items.length === 1 ? 'job' : 'jobs'} on this page</span>}
    </div>
    {error ? <FeedbackState kind="error" title="Jobs unavailable" message={error}
      action={{ label: 'Retry', onClick: () => { setError(''); focusSummary.current = true; retry() } }} />
      : !page ? <FeedbackState kind="loading" title="Loading jobs" message="Checking processing status." />
      : !page.items.length && !Object.keys(filters).length && !cursors.length
        ? <FeedbackState kind="empty" title="No jobs yet" message="Refresh after the worker starts grading." />
        : <JobStatusTable rows={page.items} />}
    {page && (next || cursors.length > 0) && <nav className="job-filters" aria-label="Job pages">
      <button className="button button-secondary" disabled={!cursors.length} onClick={() => move({ previous: true })}>Previous</button>
      <button className="button button-secondary" disabled={!next || cursors.includes(next)}
        onClick={() => next && move({ next })}>Next</button>
    </nav>}
  </Panel>
}
