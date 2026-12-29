import { useMemo } from 'react'
import { Link, useLocation } from 'react-router'
import type { V2Client } from '../../../app/workspace.ts'
import { normalize } from '../../../shared/normalize.ts'
import { PagedResults } from '../../../shared/components/PagedResults.tsx'
import { AssignmentSearch, useListQuery } from '../../../shared/assignmentSearch.tsx'
import { DataTable } from '../../../shared/components/DataTable.tsx'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { MetricCard } from '../../../shared/components/MetricCard.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { formatDateTime } from '../../../shared/display.ts'
import { deliveryCode } from '../../../shared/delivery.ts'
import { studentList } from '../StudentListBack.tsx'
import { filters, state, type Filter } from './catalog.ts'
import type { View } from './catalogPage.ts'
import { useStudentCatalog } from './useStudentCatalog.ts'

export type { View }

const screens = {
  overview: ['Overview', 'Your next deadlines and submission progress.'],
  assignments: ['My assignments', 'Find an assignment, read the problem or check your result.'],
  submit: ['Submit solution', 'Choose an open assignment that you have not submitted yet.'],
}
const tones = { ready: 'info', submitted: 'positive', closed: 'neutral', scheduled: 'pending', unknown: 'neutral' } as const

export function StudentCatalog({ api, view }: { api: V2Client; view: View }) {
  const location = useLocation()
  const origin = studentList({ listPath: location.pathname, listSearch: location.search, listKey: location.key })
  const query = useListQuery(Object.keys(filters))
  const overview = view === 'overview'
  const submit = view === 'submit'
  const filter = query.status === 'All' ? 'all' : query.status as Filter
  const search = overview ? '' : normalize(query.search)
  const requested = overview ? 1 : query.requested
  const selected = overview || submit ? 'ready' : filter
  const selection = useMemo(() => ({ view, search, requested, filter: selected }),
    [view, search, requested, selected])
  const { data, result, activity, refresh, failure } = useStudentCatalog(api, selection)
  const page = result?.page
  const now = data?.now ?? Date.now()
  const searching = !!search || (!submit && filter !== 'all')
  const [title, description] = screens[view]
  const progress = result?.totals ? undefined : 'Checking…'
  const checking = result?.pending ?? (!result ? search ? 'Searching all assignments…' : 'Checking submission status…' : '')
  return <>
    <PageHeader title={title} description={description}
      action={<div className="dashboard-actions">
        <button className="button button-ghost" disabled={activity !== 'active' || !!failure?.retryAt || (!data && !failure)}
          onClick={refresh}>Refresh</button>
        <Link className={submit ? 'button button-secondary' : 'button button-primary'} to="/student/classes">Join class</Link>
      </div>} />
    {overview && data && <div className="metric-grid metric-grid-three">
      <MetricCard label="All assignments" value={data.sorted.length} />
      <MetricCard label="To submit" value={result?.totals?.ready ?? '—'} detail={progress} tone="accent" />
      <MetricCard label="Submitted" value={result?.totals?.submitted ?? '—'} detail={progress} />
    </div>}
    <Panel className="assignment-list student-catalog" description={overview ? undefined : page?.range}
      title={overview ? 'Due next' : submit ? 'Ready to submit' : 'All assignments'}
      action={view === 'assignments' ? <Link className="text-link" to="/student/submit">Submit solution</Link>
        : <Link className="text-link" to="/student/assignments">View all assignments</Link>}>
      {!overview && <div className="table-toolbar gradebook-filters">
        <AssignmentSearch value={query.search} onChange={query.setSearch} placeholder="Title or delivery ID" />
        {!submit && <label className="assignment-status-filter">Status
          <select aria-label="Status" value={filter} onChange={e => query.setStatus(e.target.value)}>
            {Object.entries(filters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>}
      </div>}
      {activity !== 'active' ? <p role="status">Updates paused. Assignments will refresh when you return online.</p>
        : failure ? <FeedbackState kind="error" title="Assignments unavailable" message={failure.message} />
        : !data ? <FeedbackState kind="loading" title="Loading assignments" message="Checking your assignments…" />
        : <>
          {checking && <p role="status" className={page?.items.length ? 'sr-only' : undefined}>{checking}</p>}
          {result?.incomplete && <p role="alert">{page?.items.some(row => row.retryAt)
            ? 'Some checks are paused. Refresh after the time shown to check again.'
            : 'Some assignments could not be verified. Refresh to check the full list.'}</p>}
          {page && (page.items.length > 0 || (!checking && !result?.incomplete)) && <PagedResults
            page={page.page} pages={page.pages} more={result?.more} loading={!!checking} setPage={query.setPage}>
            <DataTable rows={page.items} getRowKey={item => item.id}
              emptyTitle={searching ? 'No matches' : !data.sorted.length ? 'No assignments yet' : 'No assignments ready to submit'}
              emptyMessage={searching ? 'Try a different title or filter.' : !data.sorted.length ? 'Join a class to receive assignments.' : 'Check all assignments for upcoming work or results.'}
              columns={[
                { key: 'title', label: 'Assignment', render: row => <>
                  {row.checking ? 'Checking assignment…' : !row.titleVerified ? row.title :
                    <Link className="text-link" state={origin} to={'/student/assignments/' + row.id}>{row.title}</Link>}
                  <span className="table-subtext">Delivery ID · {deliveryCode(row.id)}</span>
                </> },
                { key: 'deadline', label: 'Due date', render: row => <>
                  {formatDateTime(row.deadline_at)}
                  {state(row, now) === 'scheduled' && <span className="table-subtext">Opens {formatDateTime(row.opens_at)}</span>}
                </> },
                { key: 'status', label: 'Status', render: row => {
                  if (row.retryAt) return <>
                    <StatusBadge tone="neutral">Not verified</StatusBadge>
                    <span className="table-subtext">Retry after {new Date(row.retryAt).toLocaleString()}</span>
                  </>
                  if (row.checking) return <StatusBadge tone="neutral">Checking…</StatusBadge>
                  const status = state(row, now)
                  return <StatusBadge tone={tones[status]}>{status === 'unknown' ? 'Not verified' : filters[status]}</StatusBadge>
                } },
                { key: 'action', label: 'Action', render: row => row.submitted
                  ? <div className="student-receipt-links">
                      <Link className="text-link" state={origin} to={'/student/assignments/' + row.id}>View receipt</Link>
                      <Link className="text-link" state={origin} to={'/student/assignments/' + row.id + '/result'}>View result</Link>
                    </div>
                  : !row.checking && row.titleVerified && state(row, now) === 'ready' ? <Link className="text-link" aria-label={'Open editor for ' + row.title} state={origin} to={'/student/assignments/' + row.id}>Open editor</Link> : '—' },
              ]} />
          </PagedResults>}
        </>}
    </Panel>
  </>
}
