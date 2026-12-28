import { useState } from 'react'
import { Link } from 'react-router'
import type { Classroom, Delivery, RevisionSummary } from '../../../shared/api/v2/types.ts'
import { AssignmentSearch, normalize, pageOf } from '../../../shared/assignmentSearch.tsx'
import { DataTable } from '../../../shared/components/DataTable.tsx'
import { PagedResults } from '../../../shared/components/PagedResults.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { formatDateTime } from '../../../shared/display.ts'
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
  const { query, page } = filter
  const result = pageOf(filterDeliveries(rows, query), page, 8)
  return <Panel className="delivery-schedule" title="Delivery schedule"
    action={<button type="button" className="button button-secondary" onClick={reload}>Refresh deliveries</button>}>
    <label className="field">Search assignments
      <input type="search" placeholder="Title or delivery ID" value={query}
        onChange={e => setFilter({ query: e.target.value, page: 1 })} />
    </label>
    <PagedResults page={result.page} pages={result.pages} setPage={page => setFilter({ query, page })}
      compact={{ item: 'delivery', range: result.range, scrollPage: true }}>
      <DataTable rows={result.items} getRowKey={d => d.id}
        emptyTitle={rows.length ? 'No matching deliveries' : 'No deliveries yet'}
        emptyMessage={rows.length ? 'Try another title or delivery ID.' : 'Select an approved assignment below.'}
        columns={[
          { key: 'title', label: 'Assignment', render: d => <><strong>{d.title}</strong><span className="table-subtext">{deliveryCode(d.id)}</span></> },
          { key: 'opens', label: 'Opens', render: d => formatDateTime(d.opens_at) },
          { key: 'deadline', label: 'Deadline', render: d => formatDateTime(d.deadline_at) },
          { key: 'mode', label: 'Mode', render: d => d.mode },
          { key: 'status', label: 'Status', render: d => d.status },
          { key: 'actions', label: 'Actions', render: d => <div className="v2-actions">
            <Link className="text-link" to={'/lecturer/gradebook?class=' + d.class_id + '&delivery=' + d.id}>Gradebook</Link>
            {canEdit(d) && <button type="button" className="text-link" onClick={() => edit(d.id)}>Edit schedule</button>}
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
  const [query, setQuery] = useState('')
  const term = normalize(query)
  const matches = approved?.filter(r => normalize(r.title + ' v' + r.version + ' ' + r.revision_id).includes(term))
  return <Panel className="delivery-assign" title="Assign to class"
    description={'Only current members of ' + room.name + ' will receive this assignment.'}>
    {!approved ? <p role="status">{failed ? 'Retry titles to check approval.' : 'Checking approved assignments…'}</p>
      : !approved.length ? <Link className="text-link" to="/lecturer/assignments">Approve tests for an assignment first</Link>
      : <>
        <AssignmentSearch label="Search approved assignments" placeholder="Search approved assignments" value={query} onChange={setQuery} />
        <label className="field">Approved assignment
          <select aria-label="Approved assignment" value="" disabled={!matches?.length} onChange={e => choose(e.target.value)}>
            <option value="" disabled>{matches?.length ? 'Select an assignment' : 'No matching assignments'}</option>
            {matches?.map(r => <option key={r.revision_id} value={r.revision_id}>
              {r.title} · v{r.version} · {r.revision_id.slice(-6)}
            </option>)}
          </select>
        </label>
      </>}
  </Panel>
}
