import { type ReactNode, useState } from 'react'
import { Link } from 'react-router'
import { useTimeZone } from '../../../i18n/TimeZoneProvider.tsx'
import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import type { Classroom, Delivery, RevisionSummary } from '../../../shared/api/v2/types.ts'
import { AssignmentSearch, normalize, pageOf } from '../../../shared/assignmentSearch.tsx'
import { PagedResults } from '../../../shared/components/PagedResults.tsx'
import { WorkspaceIcon } from '../../../shared/components/WorkspaceIcon.tsx'
import { deliveryCode, filterDeliveries } from '../../../shared/delivery.ts'
import { ClassIcon, DirectoryMessage } from '../../classes/ClassDirectory.tsx'
import { ClassModal } from '../../classes/ClassModal.tsx'
import { canEdit } from './grading.ts'
import '../assignments/v2/delivery.css'
import './class-schedule.css'

const statuses: Record<Delivery['status'], string> = {
  SCHEDULED: 'Scheduled', OPEN: 'Open', CLOSED: 'Closed', GRADING: 'Grading', COMPLETED: 'Completed',
}
export type ScheduleFilter = { query: string; page: number; status: string }
type Row = Delivery & { title: string; assignment?: string; version?: number }
type ScheduleProps = {
  filter: ScheduleFilter
  setFilter: (filter: ScheduleFilter) => void
  rows: Row[]
  room: Classroom
  picker: ReactNode
  reload: () => void
  edit: (id: string) => void
}

function ScheduleTime({ at, label, deadline }: { at: string; label: string; deadline?: boolean }) {
  const { ui } = useLanguage()
  const { formatDateTime } = useTimeZone()
  const [date, time] = formatDateTime(at).split(' ')
  const remaining = Date.parse(at) - Date.now()
  const soon = deadline && remaining > 0 && remaining <= 86_400_000
  return <td data-label={label}>
    <time dateTime={at} className={soon ? 'due-soon' : undefined}>{date} <small>{time}{soon && ' · ' + ui('Due soon')}</small></time>
  </td>
}

export function DeliverySchedule({ rows, picker, room, reload, edit, filter, setFilter }: ScheduleProps) {
  const { formatDateTime, zone } = useTimeZone()
  const { ui } = useLanguage()
  const [opened, setOpened] = useState<{ id: string; detail: boolean }>()
  const current = rows.find(row => row.id === opened?.id)
  const { query, page, status } = filter
  const matches = filterDeliveries(rows, query.trim().replace(/^#(?=[a-f\d]{8}$)/i, ''))
  const result = pageOf(status ? matches.filter(row => row.status === status) : matches, page, 8)
  const mode = (row: Row) => ui(row.mode === 'AUTO' ? 'Automatic' : 'Manual')
  return <section className="schedule-list" aria-label={ui('Delivery schedule')}>
    <div className="schedule-toolbar">
      {picker}
      <AssignmentSearch label={ui('Search assignments')} placeholder={ui('Title or delivery ID')} value={query}
        onChange={query => setFilter({ ...filter, query, page: 1 })} />
      <select aria-label={ui('Filter by status')} value={status}
        onChange={e => setFilter({ ...filter, status: e.target.value, page: 1 })}>
        <option value="">{ui('All statuses')}</option>
        {Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{ui(label)}</option>)}
      </select>
      <button type="button" className="directory-icon" aria-label={ui('Refresh deliveries')} onClick={reload}><ClassIcon name="refresh" /></button>
    </div>
    <PagedResults page={result.page} pages={result.pages} setPage={page => setFilter({ ...filter, page })}
      compact={{ item: 'delivery', range: result.range, scrollPage: true }}>
      {!result.items.length ? <DirectoryMessage title={rows.length ? ui('No matching deliveries') : ui('No deliveries yet')}>
        {rows.length ? <button type="button" className="text-link" onClick={() => setFilter({ query: '', status: '', page: 1 })}>{ui('Clear filters')}</button>
          : ui('Use Assign to schedule an approved assignment.')}
      </DirectoryMessage> : <table className="schedule-table">
        <thead><tr>
          <th>{ui('Assignment')}</th><th>{ui('Opens')}</th><th>{ui('Deadline')}</th><th>{ui('Grading mode')}</th>
          <th>{ui('Status')}</th><th aria-label={ui('Actions')} />
        </tr></thead>
        <tbody>{result.items.map(row => <tr key={row.id}>
          <td><button type="button" className="delivery-title" aria-haspopup="dialog" onClick={() => setOpened({ id: row.id, detail: true })}>
            <WorkspaceIcon name="file" />
            <span><strong>{row.assignment ?? row.title}</strong><small>{row.version !== undefined && 'v' + row.version + ' · '}#{deliveryCode(row.id)}</small></span>
          </button></td>
          <ScheduleTime at={row.opens_at} label={ui('Opens')} />
          <ScheduleTime at={row.deadline_at} label={ui('Deadline')} deadline={row.status === 'OPEN' || row.status === 'SCHEDULED'} />
          <td data-label={ui('Grading mode')}>{mode(row)}</td>
          <td><span className={'delivery-status is-' + row.status}>{ui(statuses[row.status])}</span></td>
          <td><button type="button" className="directory-icon delivery-actions" aria-label={ui('Actions') + ' · ' + row.title + ' #' + deliveryCode(row.id)}
            aria-haspopup="dialog" onClick={() => setOpened({ id: row.id, detail: false })}><ClassIcon name="more" /></button></td>
        </tr>)}</tbody>
      </table>}
    </PagedResults>
    <div className="schedule-zone">{ui('Time zone')} · {zone}</div>
    {current && opened && <ClassModal title={ui(opened.detail ? 'Delivery details' : 'Delivery actions')} close={() => setOpened(undefined)}>
      <div className="schedule-options">
        <strong>{current.title}</strong>
        <span>{room.name} · #{deliveryCode(current.id)}</span>
        {opened.detail ? <dl className="delivery-dates">
          <dt>{ui('Status')}</dt><dd>{ui(statuses[current.status])}</dd>
          <dt>{ui('Opens')}</dt><dd>{formatDateTime(current.opens_at)}</dd>
          <dt>{ui('Deadline')}</dt><dd>{formatDateTime(current.deadline_at)}</dd>
          <dt>{ui('Time zone')}</dt><dd>{zone}</dd>
          <dt>{ui('Grading mode')}</dt><dd>{mode(current)}</dd>
        </dl> : <button type="button" className="button button-secondary" onClick={() => setOpened({ ...opened, detail: true })}>{ui('View details')}</button>}
        {canEdit(current) && <button type="button" className="button button-secondary" onClick={() => {
          setOpened(undefined)
          edit(current.id)
        }}>{ui('Edit schedule')}</button>}
        <Link className="button button-primary" to={'/lecturer/gradebook?class=' + current.class_id + '&delivery=' + current.id}>{ui('Gradebook')}</Link>
      </div>
    </ClassModal>}
  </section>
}

type ApprovedProps = {
  room: Classroom
  approved: RevisionSummary[]
  rows: Row[]
  close: () => void
  choose: (id: string) => void
}

export function ApprovedAssignments({ room, approved, rows, close, choose }: ApprovedProps) {
  const { ui } = useLanguage()
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const term = normalize(query)
  const matches = approved.filter(r => normalize(r.title + ' v' + r.version + ' ' + r.revision_id).includes(term))
  const result = pageOf(matches, page, 6)
  const assigned = new Set(rows.map(row => row.revision_id))
  return <ClassModal title={ui('Select an assignment')} close={close}>
    <div className="class-chooser delivery-chooser">
      <div className="delivery-step">{ui('Step')} 1/3 · {room.name} · ID {room.id.slice(-6)}</div>
      {!approved.length ? <Link className="text-link" to="/lecturer/assignments">{ui('Approve tests for an assignment first')}</Link>
        : <>
          <AssignmentSearch label={ui('Search approved assignments')} placeholder={ui('Search approved assignments')}
            value={query} onChange={value => { setQuery(value); setPage(1) }} />
          {!matches.length ? <DirectoryMessage title={ui('No matching assignments')} /> :
            <PagedResults key={query} page={result.page} pages={result.pages} setPage={setPage}
              compact={{ item: 'assignment', range: result.range }}>
              {result.items.map(r => <button key={r.revision_id} type="button" className="delivery-choice" onClick={() => choose(r.revision_id)}>
                <WorkspaceIcon name="file" />
                <span><strong>{r.title}</strong><small>v{r.version} · {r.revision_id.slice(-6)}
                  {assigned.has(r.revision_id) && ' · ' + ui('Assigned before')}</small></span>
                <ClassIcon name="right" />
              </button>)}
            </PagedResults>}
        </>}
    </div>
  </ClassModal>
}
