import { useTimeZone } from '../../../i18n/TimeZoneProvider.tsx'
import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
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
  const { formatDateTime, zone } = useTimeZone()
  const { ui, language } = useLanguage()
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
    <PageHeader title={ui(title)} description={ui(description)}
      action={<div className="dashboard-actions">
        <button className="button button-ghost" disabled={activity !== 'active' || !!failure?.retryAt || (!data && !failure)}
          onClick={refresh}>{ui('Refresh')}</button>
        <Link className={submit ? 'button button-secondary' : 'button button-primary'} to="/student/classes">{ui('Join class')}</Link>
      </div>} />
    {overview && data && <div className="metric-grid metric-grid-three">
      <MetricCard label={ui('All assignments')} value={data.sorted.length} />
      <MetricCard label={ui('To submit')} value={result?.totals?.ready ?? '—'} detail={progress && ui(progress)} tone="accent" />
      <MetricCard label={ui('Submitted')} value={result?.totals?.submitted ?? '—'} detail={progress && ui(progress)} />
    </div>}
    <Panel className="assignment-list student-catalog" description={overview || !page ? undefined : ui(page.range)}
      title={overview ? ui('Due next') : submit ? ui('Ready to submit') : ui('All assignments')}
      action={view === 'assignments' ? <Link className="text-link" to="/student/submit">{ui('Submit solution')}</Link>
        : <Link className="text-link" to="/student/assignments">{ui('View all assignments')}</Link>}>
      {!overview && <div className="table-toolbar gradebook-filters">
        <AssignmentSearch value={query.search} onChange={query.setSearch} placeholder={ui('Title or delivery ID')} />
        {!submit && <label className="assignment-status-filter">{ui('Status')}
          <select aria-label={ui('Status')} value={filter} onChange={e => query.setStatus(e.target.value)}>
            {Object.entries(filters).map(([key, label]) => <option key={key} value={key}>{ui(label)}</option>)}
          </select>
        </label>}
      </div>}
      {activity !== 'active' ? <p role="status">{ui('Updates paused. Assignments will refresh when you return online.')}</p>
        : failure ? <FeedbackState kind="error" title={ui('Assignments unavailable')} message={ui(failure.message)} />
        : !data ? <FeedbackState kind="loading" title={ui('Loading assignments')} message={ui('Checking your assignments…')} />
        : <>
          {checking && <p role="status" className={page?.items.length ? 'sr-only' : undefined}>{ui(checking)}</p>}
          {result?.incomplete && <p role="alert">{page?.items.some(row => row.retryAt)
            ? ui('Some checks are paused. Refresh after the time shown to check again.')
            : ui('Some assignments could not be verified. Refresh to check the full list.')}</p>}
          {page && (page.items.length > 0 || (!checking && !result?.incomplete)) && <PagedResults
            page={page.page} pages={page.pages} more={result?.more} loading={!!checking} setPage={query.setPage}>
            <DataTable rows={page.items} getRowKey={item => item.id}
              emptyTitle={searching ? ui('No matches') : !data.sorted.length ? ui('No assignments yet') : ui('No assignments ready to submit')}
              emptyMessage={searching ? ui('Try a different title or filter.') : !data.sorted.length ? ui('Join a class to receive assignments.') : ui('Check all assignments for upcoming work or results.')}
              columns={[
                { key: 'title', label: ui('Assignment'), render: row => <>
                  {row.checking ? ui('Checking assignment…') : !row.titleVerified ? (row.fallbackTitle ? ui('Delivery') + ' ' + row.id.slice(-8) : row.title) :
                    <Link className="text-link" state={origin} to={'/student/assignments/' + row.id}>{row.title}</Link>}
                  <span className="table-subtext">{ui('Delivery ID ·')} {deliveryCode(row.id)}</span>
                </> },
                { key: 'deadline', label: ui('Due date'), render: row => <>
                  {formatDateTime(row.deadline_at)}
                  {state(row, now) === 'scheduled' && <span className="table-subtext">{ui('Opens')} {formatDateTime(row.opens_at)}</span>}
                </> },
                { key: 'status', label: ui('Status'), render: row => {
                  if (row.retryAt) return <>
                    <StatusBadge tone="neutral">{ui('Not verified')}</StatusBadge>
                    <span className="table-subtext">{ui('Retry after')} {language === 'vi' ? formatDateTime(row.retryAt, true) : new Date(row.retryAt).toLocaleString(undefined, { timeZone: zone })}</span>
                  </>
                  if (row.checking) return <StatusBadge tone="neutral">{ui('Checking…')}</StatusBadge>
                  const status = state(row, now)
                  return <StatusBadge tone={tones[status]}>{status === 'unknown' ? ui('Not verified') : ui(filters[status])}</StatusBadge>
                } },
                { key: 'action', label: ui('Action'), render: row => row.submitted
                  ? <div className="student-receipt-links">
                      <Link className="text-link" state={origin} to={'/student/assignments/' + row.id}
                        aria-label={ui('View receipt') + (row.titleVerified ? ' · ' + row.title : '') + ' · ' + deliveryCode(row.id)}>{ui('View receipt')}</Link>
                      <Link className="text-link" state={origin} to={'/student/assignments/' + row.id + '/result'}
                        aria-label={ui('View result') + (row.titleVerified ? ' · ' + row.title : '') + ' · ' + deliveryCode(row.id)}>{ui('View result')}</Link>
                    </div>
                  : !row.checking && row.titleVerified && state(row, now) === 'ready' ? <Link className="text-link" aria-label={ui('Open editor for') + ' ' + row.title} state={origin} to={'/student/assignments/' + row.id}>{ui('Open editor')}</Link> : '—' },
              ]} />
          </PagedResults>}
        </>}
    </Panel>
  </>
}
