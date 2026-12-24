import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { V2Client } from '../../../app/workspace.ts'
import { readError } from '../../../shared/api/errors.ts'
import { pageOf, Pages, useListQuery } from '../../../shared/assignmentSearch.tsx'
import { DataTable } from '../../../shared/components/DataTable.tsx'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { MetricCard } from '../../../shared/components/MetricCard.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { formatDateTime } from '../../../shared/display.ts'
import { deliveryCode } from '../../../shared/delivery.ts'
import { catalog, filters, nextChange, selectRows, state, type Entry, type Filter } from './catalog.ts'

const screens = {
  overview: ['Overview', 'Your next deadlines and submission progress.'],
  assignments: ['My assignments', 'Find an assignment, read the problem or check your result.'],
  submit: ['Submit solution', 'Choose an open assignment that you have not submitted yet.'],
}
export type View = keyof typeof screens
const tones = { ready: 'info', submitted: 'positive', closed: 'neutral', scheduled: 'pending', unknown: 'neutral' } as const

export function StudentCatalog({ api, view }: { api: V2Client; view: View }) {
  const [rows, setRows] = useState<Entry[]>()
  const [error, setError] = useState('')
  const [version, refresh] = useState(0)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setError('')
    setRows(undefined)
    void api.myDeliveries(signal).then(list => catalog(api, list, signal)).then(entries => {
      if (!signal.aborted) { setNow(Date.now()); setRows(entries) }
    }).catch(cause => { if (!signal.aborted) setError(readError(cause)) })
    return () => controller.abort()
  }, [api, version])
  useEffect(() => {
    if (!rows) return
    const next = nextChange(rows, now)
    if (next === undefined) return
    const timer = window.setTimeout(() => {
      setNow(Date.now())
      if (Date.now() >= next) refresh(n => n + 1)
    }, Math.min(2147483647, next - Date.now() + 1))
    return () => window.clearTimeout(timer)
  }, [rows, now])

  const query = useListQuery(Object.keys(filters))
  const overview = view === 'overview'
  const submit = view === 'submit'
  const filter = query.status === 'All' ? 'all' : query.status as Filter
  const ready = selectRows(rows ?? [], '', 'ready', now)
  const visible = overview ? ready.slice(0, 3) : selectRows(rows ?? [], query.search, submit ? 'ready' : filter, now)
  const page = pageOf(visible, query.requested, 8)
  const unknown = rows?.some(row => row.submitted === undefined && state(row, now) !== 'scheduled')
  const unverifiedOpen = rows?.some(row => state(row, now) === 'unknown')
  const incomplete = !visible.length && !query.search &&
    (overview || submit || filter === 'ready' ? unverifiedOpen : filter === 'submitted' && unknown)
  const searching = !!query.search || (!submit && filter !== 'all')
  const [title, description] = screens[view]
  return <>
    <PageHeader eyebrow="Student workspace" title={title} description={description}
      action={<div className="dashboard-actions">
        <button className="button button-secondary" disabled={!rows && !error} onClick={() => refresh(n => n + 1)}>Refresh</button>
        <Link className="button button-primary" to="/student/classes">Join class</Link>
      </div>} />
    {overview && rows && <div className="metric-grid metric-grid-three">
      <MetricCard label="All assignments" value={rows.length} />
        <MetricCard label="To submit" value={unverifiedOpen ? '—' : ready.length} tone="accent" />
        <MetricCard label="Submitted" value={unknown ? '—' : rows.filter(row => row.submitted).length} />
    </div>}
    <Panel title={overview ? 'Due next' : submit ? 'Ready to submit' : 'All assignments'}
      action={view === 'assignments' ? <Link className="text-link" to="/student/submit">Submit solution</Link>
        : <Link className="text-link" to="/student/assignments">View all assignments</Link>}>
      {error ? <FeedbackState kind="error" title="Assignments unavailable" message={error} />
        : !rows ? <FeedbackState kind="loading" title="Loading assignments" message="Checking submission status…" />
        : <>
          {unknown && !incomplete && <p role="status">Some submission statuses could not be verified. Refresh before submitting.</p>}
          {!overview && <div className="table-toolbar assignment-list-toolbar">
            <label className="field">Search assignments
              <input type="search" placeholder="Title or delivery ID" value={query.search} onChange={e => query.setSearch(e.target.value)} />
            </label>
            {!submit && <label className="assignment-status-filter">Status
              <select aria-label="Status" value={filter} onChange={e => query.setStatus(e.target.value)}>
                {Object.entries(filters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>}
          </div>}
          {incomplete ? <FeedbackState kind="error" title="Submission status unavailable"
            message="Refresh to check which assignments are ready to submit." /> :
          <DataTable rows={page.items} getRowKey={item => item.id}
            emptyTitle={searching ? 'No matches' : !rows.length ? 'No assignments yet' : 'No assignments ready to submit'}
            emptyMessage={searching ? 'Try a different title or filter.' : !rows.length ? 'Join a class to receive assignments.' : 'Check all assignments for upcoming work or results.'}
            columns={[
              { key: 'title', label: 'Assignment', render: row => <>
                {state(row, now) === 'scheduled' ? row.title :
                  <Link className="text-link" to={'/student/assignments/' + row.id}>{row.title}</Link>}
                <span className="table-subtext">Delivery ID · {deliveryCode(row.id)}</span>
              </> },
              { key: 'deadline', label: 'Due date', render: row => <>
                {formatDateTime(row.deadline_at)}
                {state(row, now) === 'scheduled' && <span className="table-subtext">Opens {formatDateTime(row.opens_at)}</span>}
              </> },
              { key: 'status', label: 'Status', render: row => {
                const status = state(row, now)
                return <StatusBadge tone={tones[status]}>{status === 'unknown' ? 'Not verified' : filters[status]}</StatusBadge>
              } },
              { key: 'action', label: 'Action', render: row => row.submitted
                ? <div className="v2-actions">
                    <Link className="text-link" to={'/student/assignments/' + row.id}>View receipt</Link>
                    <Link className="text-link" to={'/student/assignments/' + row.id + '/result'}>View result</Link>
                  </div>
                : state(row, now) === 'ready' ? <Link className="button button-secondary button-small" to={'/student/assignments/' + row.id}>Open editor</Link> : '—' },
            ]} />}
          <Pages page={page.page} pages={page.pages} setPage={query.setPage} />
        </>}
    </Panel>
  </>
}
