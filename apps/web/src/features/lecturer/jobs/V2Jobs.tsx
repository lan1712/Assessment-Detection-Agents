import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { useEffect, useReducer, useRef, useState } from 'react'
import type { V2Client } from '../../../app/workspace.ts'
import type { Delivery, DeliveryJob, BatchProgress } from '../../../shared/api/v2/types.ts'
import { Panel } from '../../../shared/components/Panel.tsx'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { useTimeZone } from '../../../i18n/TimeZoneProvider.tsx'
import { WorkspaceIcon } from '../../../shared/components/WorkspaceIcon.tsx'
import { useJobMonitor } from './useJobMonitor.ts'
import { JobDrawer, JobStatusTable } from './JobStatusTable.tsx'
import { jobFilters, languages, nextJobQuery, stages, states, type ServerFilters } from './jobPresentation.ts'
import './job-monitor.css'
import './monitor-v2.css'

const batchLabels = { GRADING: 'Grading', BLOCKED: 'Blocked', AWAITING_REVIEW: 'Awaiting review', COMPLETED: 'Completed' }

function Summary({ data }: { data: BatchProgress }) {
  const { ui } = useLanguage()
  const count = data.batch.accepted_count
  return <section className="panel job-summary" aria-label={ui('Grading batch')}>
    <div><WorkspaceIcon name="activity" /><span>{ui('Grading batch')}
      <strong className={data.status === 'BLOCKED' ? 'job-danger' : ''}>{ui(batchLabels[data.status])}</strong></span></div>
    <div>{ui('Submissions accepted')}<strong>{count}</strong></div>
    <div>{ui('Blocked submissions')}<strong className={data.blocked ? 'job-danger' : ''}>{data.blocked}</strong></div>
    <div>{count ? <>
      <span>{ui('Published')} <b>{data.published} / {count}</b></span>
      <progress aria-label={ui('Published')} value={data.published} max={count} />
    </> : ui('No submissions received.')}</div>
  </section>
}

export type JobView = { query: ReturnType<typeof nextJobQuery>; search: string; paused: boolean }

export function V2Jobs({ api, row, views }: { api: V2Client; row: Delivery; views: Map<string, JobView> }) {
  const { ui } = useLanguage()
  const { formatDateTime } = useTimeZone()
  const [saved] = useState(() => views.get(row.id))
  const [query, dispatch] = useReducer(nextJobQuery, saved?.query ?? { filters: {}, cursors: [] })
  const { filters, cursors } = query
  const [search, setSearch] = useState(saved?.search ?? '')
  const [inspected, inspect] = useState<DeliveryJob>()
  const monitor = useJobMonitor(api, row, query, !!inspected, saved?.paused)
  useEffect(() => {
    views.set(row.id, { query, search, paused: monitor.paused })
  }, [views, row.id, query, search, monitor.paused])
  const { data, error, busy, offline, limited } = monitor
  const page = data?.page
  const summary = useRef<HTMLSpanElement>(null)
  const focusSummary = useRef(false)
  useEffect(() => {
    if (page && focusSummary.current) {
      summary.current?.focus()
      focusSummary.current = false
    }
  }, [page])

  function move(action: Parameters<typeof nextJobQuery>[1]) {
    setSearch('')
    focusSummary.current = !('filters' in action)
    dispatch(action)
  }
  function filter(key: keyof ServerFilters, label: string, all: string, options: Record<string, string>) {
    return <select aria-label={ui(label)} value={filters[key] ?? ''} disabled={offline || limited} onChange={e =>
      move({ filters: jobFilters({ ...filters, [key]: e.target.value }) })}>
      <option value="">{ui(all)}</option>
      {Object.entries(options).filter(([value]) => value !== 'AUTO_RETRY').map(([value, name]) =>
        <option key={value} value={value}>{ui(value === 'QUEUED' ? 'Queued (includes auto-retry)' : name)}</option>)}
    </select>
  }
  const next = page?.next_cursor
  const term = search.trim().toLowerCase().replace(/^#/, '')
  const rows = page?.items.filter(item => !term || item.job_id.includes(term) || item.submission_id?.includes(term)) ?? []
  const filtered = !!search || Object.keys(filters).length > 0
  const pauseLabel = ui(monitor.paused ? 'Resume automatic updates' : 'Pause automatic updates')
  return <>
    {data?.batch && <Summary data={data.batch} />}
    <Panel title={ui('Processing jobs')} className="v2-jobs"
      action={<div className="job-controls">
        {data && <small>{ui('Last checked')} {formatDateTime(data.updated, true)}</small>}
        <span className={monitor.automatic ? 'job-live' : ''}>{ui(offline ? 'Offline' : monitor.automatic
          ? 'Auto-refresh' : monitor.paused || cursors.length ? 'Paused' : 'Manual refresh')}</span>
        {monitor.canPause && <button type="button" className="button button-secondary" disabled={offline || busy || limited}
          aria-label={pauseLabel} title={pauseLabel} onClick={monitor.toggle}>
          <WorkspaceIcon name={monitor.paused ? 'play' : 'pause'} />
        </button>}
        <button type="button" className="button button-secondary" disabled={busy || offline || limited}
          title={ui('Refresh jobs')} aria-label={ui('Refresh jobs')} onClick={monitor.reload}><WorkspaceIcon name="reload" /></button>
      </div>}>
      <div className="job-tools">
        {filter('stage', 'Stage', 'All stages', stages)}
        {filter('state', 'Status', 'All statuses', states)}
        {filter('language', 'Language', 'All languages', languages)}
        <input type="search" value={search} onChange={e => setSearch(e.target.value)}
          placeholder={ui('Find job or submission ID on this page')} aria-label={ui('Find job or submission ID on this page')} />
        {filtered && <button className="text-link" disabled={offline || limited} onClick={() => {
          if (Object.keys(filters).length) move({ filters: {} })
          else setSearch('')
        }}>{ui('Clear filters')}</button>}
      </div>
      {offline && <p role="status">{ui('Offline. Automatic updates paused.')}</p>}
      {error && <FeedbackState kind="error" title={ui('Jobs unavailable')} message={ui(error) + (page ? ' ' + ui('Showing the last successful update.') : '')}
        action={limited || offline ? undefined : { label: ui('Retry'), onClick: () => { focusSummary.current = true; monitor.reload() } }} />}
      {!page ? !error && !offline && <FeedbackState kind="loading" title={ui('Loading jobs')} message={ui('Checking processing status.')} />
        : !page.items.length && !filtered && !cursors.length && !next
          ? <FeedbackState kind="empty" title={ui('No jobs yet')} message={ui(data?.batch ? 'Refresh after the worker starts grading.' : 'This delivery has no grading batch yet. Refresh deliveries to check again.')} />
          : <JobStatusTable rows={rows} inspect={inspect} />}
      {page && <nav className="job-pages" aria-label={ui('Job pages')}>
        <span ref={summary} tabIndex={-1} role="status">{ui('Page')} {cursors.length + 1} · {rows.length} {ui(rows.length === 1 ? 'job' : 'jobs')} {ui('on this page')}</span>
        {(next || cursors.length > 0) && <>
          <button className="button button-secondary" disabled={offline || limited || !cursors.length} onClick={() => move({ previous: true })}>{ui('Previous')}</button>
          <button className="button button-secondary" disabled={offline || limited || !next || cursors.includes(next)}
            onClick={() => next && move({ next })}>{ui('Next')}</button>
        </>}
      </nav>}
      {inspected && page && <JobDrawer job={inspected} rows={page.items} close={() => inspect(undefined)} />}
    </Panel>
  </>
}
