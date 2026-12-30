import { useTimeZone } from '../../../i18n/TimeZoneProvider.tsx'
import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { useState } from 'react'
import { Link } from 'react-router'
import type { Classroom, Delivery, RevisionSummary } from '../../../shared/api/v2/types.ts'
import { AssignmentSearch, normalize, pageOf } from '../../../shared/assignmentSearch.tsx'
import { DataTable } from '../../../shared/components/DataTable.tsx'
import { PagedResults } from '../../../shared/components/PagedResults.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { deliveryCode, filterDeliveries } from '../../../shared/delivery.ts'
import { canEdit } from './grading.ts'
import '../assignments/v2/delivery.css'

export type ScheduleFilter = { query: string; page: number }

type ScheduleProps = {
  filter: ScheduleFilter
  setFilter: (filter: ScheduleFilter) => void
  rows: (Delivery & { title: string })[]
  reload: () => void
  edit: (id: string) => void
}

export function DeliverySchedule({ rows, reload, edit, filter, setFilter }: ScheduleProps) {
  const { formatDateTime } = useTimeZone()
  const { ui } = useLanguage()
  const { query, page } = filter
  const result = pageOf(filterDeliveries(rows, query), page, 8)
  return <Panel className="delivery-schedule" title={ui('Delivery schedule')}
    action={<button type="button" className="button button-secondary" onClick={reload}>{ui('Refresh deliveries')}</button>}>
    <label className="field">{ui('Search assignments')}
      <input type="search" placeholder={ui('Title or delivery ID')} value={query}
        onChange={e => setFilter({ query: e.target.value, page: 1 })} />
    </label>
    <PagedResults page={result.page} pages={result.pages} setPage={page => setFilter({ query, page })}
      compact={{ item: 'delivery', range: result.range, scrollPage: true }}>
      <DataTable rows={result.items} getRowKey={d => d.id}
        emptyTitle={rows.length ? ui('No matching deliveries') : ui('No deliveries yet')}
        emptyMessage={rows.length ? ui('Try another title or delivery ID.') : ui('Select an approved assignment below.')}
        columns={[
          { key: 'title', label: ui('Assignment'), render: d => <><strong>{d.title}</strong><span className="table-subtext">{deliveryCode(d.id)}</span></> },
          { key: 'opens', label: ui('Opens'), render: d => formatDateTime(d.opens_at) },
          { key: 'deadline', label: ui('Deadline'), render: d => formatDateTime(d.deadline_at) },
          { key: 'mode', label: ui('Mode'), render: d => ui(d.mode) },
          { key: 'status', label: ui('Status'), render: d => ui(d.status) },
          { key: 'actions', label: ui('Actions'), render: d => <div className="v2-actions">
            <Link className="text-link" to={'/lecturer/gradebook?class=' + d.class_id + '&delivery=' + d.id}>{ui('Gradebook')}</Link>
            {canEdit(d) && <button type="button" className="text-link" onClick={() => edit(d.id)}>{ui('Edit schedule')}</button>}
          </div> },
        ]} />
    </PagedResults>
  </Panel>
}

type ApprovedProps = {
  room: Classroom
  approved?: RevisionSummary[]
  failed: boolean
  choose: (id: string) => void
}

export function ApprovedAssignments({ room, approved, failed, choose }: ApprovedProps) {
  const { ui } = useLanguage()
  const [query, setQuery] = useState('')
  const term = normalize(query)
  const matches = approved?.filter(r => normalize(r.title + ' v' + r.version + ' ' + r.revision_id).includes(term))
  return <Panel className="delivery-assign" title={ui('Assign to class')}
    description={ui('Only current members of') + ' ' + room.name + ' ' + ui('will receive this assignment.')}>
    {!approved ? <p role="status">{failed ? ui('Retry titles to check approval.') : ui('Checking approved assignments…')}</p>
      : !approved.length ? <Link className="text-link" to="/lecturer/assignments">{ui('Approve tests for an assignment first')}</Link>
      : <>
        <AssignmentSearch label={ui('Search approved assignments')} placeholder={ui('Search approved assignments')} value={query} onChange={setQuery} />
        <label className="field">{ui('Approved assignment')}
          <select aria-label={ui('Approved assignment')} value="" disabled={!matches?.length} onChange={e => choose(e.target.value)}>
            <option value="" disabled>{matches?.length ? ui('Select an assignment') : ui('No matching assignments')}</option>
            {matches?.map(r => <option key={r.revision_id} value={r.revision_id}>
              {r.title} · v{r.version} · {r.revision_id.slice(-6)}
            </option>)}
          </select>
        </label>
      </>}
  </Panel>
}
