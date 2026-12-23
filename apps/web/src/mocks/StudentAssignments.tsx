import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '../shared/components/PageHeader.tsx'
import { Panel } from '../shared/components/Panel.tsx'
import { StatusBadge } from '../shared/components/StatusBadge.tsx'
import { DataTable, type DataColumn } from '../shared/components/DataTable.tsx'
import { labels, type Receipt } from './languages.ts'
import type { StudentItem } from './deliveries.ts'
import { statuses, studentList, type StudentRow } from './studentList.ts'
import './studentAssignments.css'

const tones = { todo: 'info', missed: 'danger', submitted: 'positive' } as const
const dates = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
})

type Props = { items: StudentItem[]; receipts: Receipt[]; username: string; now: number }

export function StudentAssignments({ items, receipts, username, now }: Props) {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const room = params.get('room') ?? ''
  const language = params.get('language') ?? ''
  const status = params.get('status') ?? ''
  const { rooms, groups, counts, total, submitted, visible } = studentList(items, receipts, username,
    { q, room, language, status })
  const filtered = Boolean(q || room || language || status)
  const suffix = params.size ? '?' + params.toString() : ''
  const all = counts.todo + counts.submitted + counts.missed

  function update(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  function classLabel(group: typeof rooms[number]) {
    return rooms.some(other => other.id !== group.id && other.name === group.name)
      ? group.name + ' · ' + group.id.slice(-6) : group.name
  }

  const columns: DataColumn<StudentRow>[] = [
    { key: 'title', label: 'Assignment', render: row =>
      <Link className="text-link" to={'/student/assignments/' + encodeURIComponent(row.id) + suffix}>{row.title}</Link> },
    { key: 'language', label: 'Language', render: row => row.languages.map(l => labels[l.language]).join(' / ') },
    { key: 'deadline', label: 'Deadline', render: row => row.deadline ? <>
      <time dateTime={row.deadline}>{dates.format(new Date(row.deadline))}</time>
      {row.status === 'todo' && Date.parse(row.deadline) - now <= 86400000 &&
        <span className="table-subtext due-soon">Due within 24 hours</span>}
    </> : 'No deadline' },
    { key: 'status', label: 'Status', render: row =>
      <StatusBadge tone={tones[row.status]}>{statuses[row.status]}</StatusBadge> },
  ]

  return <>
    <PageHeader eyebrow="Mock workspace" title="My assignments"
      description={'Upcoming deadlines first · ' + dates.resolvedOptions().timeZone}
      action={<Link className="button button-secondary" to="/student/classes">My classes</Link>} />
    {!total ? <Panel title="No assignments yet" description="Assignments appear when your lecturer opens them.">
      <Link className="text-link" to="/student/classes">Join a class</Link>
    </Panel> : <>
      <section className="panel student-tools" aria-label="Assignment filters">
        <div className="student-progress">
          <strong>{submitted + ' of ' + total + ' submitted'}</strong>
          <progress max={total} value={submitted} aria-label="Overall submission progress" />
          <span>{Math.round(submitted * 100 / total)}%</span>
        </div>
        <div className="student-filters">
          <label className="field">Search
            <input type="search" name="q" placeholder="Assignment or class name" value={q}
              onChange={e => update('q', e.target.value)} />
          </label>
          <label className="field">Class
            <select name="room" value={room} onChange={e => update('room', e.target.value)}>
              <option value="">All classes</option>
              {room && !rooms.some(g => g.id === room) && <option disabled value={room}>Class unavailable</option>}
              {rooms.map(g => <option key={g.id} value={g.id}>{classLabel(g)}</option>)}
            </select>
          </label>
          <label className="field">Language
            <select name="language" value={language} onChange={e => update('language', e.target.value)}>
              <option value="">All languages</option><option value="cpp">C++</option><option value="python">Python</option>
            </select>
          </label>
        </div>
        <div className="student-status" role="group" aria-label="Submission status">
          <button type="button" aria-pressed={!status} onClick={() => update('status', '')}>All ({all})</button>
          {Object.entries(statuses).map(([key, label]) =>
            <button type="button" key={key} aria-pressed={status === key} onClick={() => update('status', key)}>
              {label} ({counts[key as keyof typeof counts]})
            </button>)}
          {filtered && <button className="text-link" type="button" onClick={() => setParams({}, { replace: true })}>Clear filters</button>}
        </div>
        <span className="sr-only" role="status">{visible} assignments shown</span>
      </section>
      {!visible && <Panel title="No matching assignments" description="Clear the filters or try a different search.">{null}</Panel>}
      {groups.map(group => <Panel key={group.id} title={classLabel(group)} className="student-group"
        action={<span>{group.submitted} of {group.total} submitted</span>}>
        <DataTable columns={columns} rows={group.rows} getRowKey={row => row.id} />
      </Panel>)}
    </>}
  </>
}
