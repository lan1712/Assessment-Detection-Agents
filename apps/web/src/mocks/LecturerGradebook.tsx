import { useEffect, useState } from 'react'
import { mockOverlap } from './PairComparison.tsx'
import { runDue } from './publicationStore.ts'
import { PublicationDialog } from './PublicationDialog.tsx'
import { Link, useSearchParams } from 'react-router'
import { useAuth } from '../features/auth/useAuth.ts'
import { DataTable, type DataColumn } from '../shared/components/DataTable.tsx'
import { PageHeader } from '../shared/components/PageHeader.tsx'
import { Panel } from '../shared/components/Panel.tsx'
import { StatusBadge } from '../shared/components/StatusBadge.tsx'
import { formatDateTime, formatScore } from '../shared/display.ts'
import { readDemo, saveShared, withStoreLock } from './sharedStore.ts'
import { readSchedule } from './deliveries.ts'
import { useMockStore } from './useMockStore.ts'
import { labels } from './languages.ts'
import { presentation } from './studentResults.ts'
import { lecturerRows, filterGrades, queues, exampleGrades, riskLabels, reviewLabel, type Context, type Grade } from './gradebook.ts'
import './studentAssignments.css'
import './gradebook.css'

function choices(rows: Context[], key: 'room' | 'assignment') {
  const names = new Map(rows.map(row => [row[key], key === 'room' ? row.className : row.title]))
  const counts = new Map<string, number>()
  for (const name of names.values()) counts.set(name, (counts.get(name) ?? 0) + 1)
  return new Map([...names].map(([id, name]) => [id, counts.get(name)! > 1 ? name + ' · ' + id.slice(-6) : name]))
}

export default function LecturerGradebook() {
  const { user, mode } = useAuth()
  const revision = useMockStore()
  const [params, setParams] = useSearchParams()
  const [selected, setSelected] = useState<Grade>()
  const [notice, setNotice] = useState('')
  const owner = mode === 'mock' && user?.role === 'lecturer' ? user.username.toLowerCase() : undefined
  const examples = params.get('view') === 'examples'
  useEffect(() => {
    if (!owner || examples || revision <= 0) return
    let active = true
    const tick = () => {
      void withStoreLock(() => {
        if (!active) return
        const demo = readDemo()
        if (runDue(readSchedule(demo.items), demo.receipts, owner, Date.now())) saveShared(demo)
      }).catch(() => { if (active) setNotice('Mock Worker could not update results. Retry by reloading.') })
    }
    tick()
    const timer = window.setInterval(tick, 60000)
    return () => { active = false; window.clearInterval(timer) }
  }, [owner, examples, revision])
  if (mode !== 'mock' || user?.role !== 'lecturer') return null
  let rows: Grade[] = exampleGrades
  let contexts: Context[] = exampleGrades
  if (!examples) {
    if (!revision) return <p role="status">Loading gradebook...</p>
    if (revision < 0) return <p role="alert">Cannot load browser storage.</p>
    try {
      const demo = readDemo()
      const owned = lecturerRows(readSchedule(demo.items), demo.receipts, user.username.toLowerCase())
      rows = owned.rows
      contexts = owned.contexts
    } catch { return <p role="alert">Cannot read mock submissions in this browser.</p> }
  }
  const rooms = choices(contexts, 'room')
  const assignments = choices(contexts, 'assignment')
  const inScope = (row: Context) => (!params.get('room') || params.get('room') === row.room) &&
    (!params.get('assignment') || params.get('assignment') === row.assignment)
  const empty = contexts.some(inScope) && !rows.some(inScope)
  const { visible, counts, active } = filterGrades(rows, params)
  const filtered = ['q', 'room', 'assignment', 'language', 'risk', 'queue'].some(key => params.has(key))
  function update(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  function select(key: string, label: string, all: string, options: Map<string, string>) {
    const value = params.get(key) ?? ''
    return <label className="field">{label}
      <select name={key} value={value} onChange={e => update(key, e.target.value)}>
        <option value="">{all}</option>
        {value && !options.has(value) && <option value={value}>Unavailable</option>}
        {[...options].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  }
  const columns: DataColumn<Grade>[] = [
    { key: 'student', label: 'Student', render: row => <><strong>{row.student_code}</strong>
      <span className="table-subtext">{labels[row.language]}</span></> },
    { key: 'assignment', label: 'Assignment', render: row => <>{assignments.get(row.assignment)}
      <span className="table-subtext">{rooms.get(row.room)}</span>
      {row.deadline && <span className="table-subtext">Due {formatDateTime(row.deadline)}</span>}</> },
    { key: 'risk', label: 'Similarity', render: row => row.reason
      ? <span className="comparison-reason">{riskLabels[row.reason]}</span> : <StatusBadge
      tone={row.risk === 'high' ? 'danger' : row.risk === 'medium' ? 'pending' : row.risk === 'low' ? 'info' : 'neutral'}>
      {riskLabels[row.risk ?? 'unknown'] + (row.assessment && row.risk ? ' · ' + mockOverlap[row.risk] + '% mock' : '')}</StatusBadge> },
    { key: 'proposed', label: 'Proposed', render: row => formatScore(row.proposed_score) },
    { key: 'final', label: 'Final', render: row => row.status === 'PUBLISHED'
      ? <strong>{formatScore(row.final_score)}</strong> : '—' },
    { key: 'status', label: 'Publication', render: row => {
      const [, tone] = presentation[row.held ? 'HELD' : row.status]
      return <><StatusBadge tone={tone}>{reviewLabel(row)}</StatusBadge>
        {row.status === 'MEET_LECTURER' && <span className="table-subtext">Viva required</span>}
        {row.status === 'PUBLISHED' && row.publication_method === 'AUTO' && <span className="table-subtext">Automatic</span>}</>
    } },
  ]
  if (!examples) columns.push({ key: 'review', label: 'Action', render: row => row.status === 'FAILED' ? 'Unavailable' :
    <button type="button" className="text-link" onClick={() => { setNotice(''); setSelected(row) }}>Review</button> })
  return <>
    <PageHeader eyebrow={examples ? 'Mock examples' : 'Lecturer workspace'} title="Gradebook"
      description={examples ? 'Read-only examples. These grades are separate from your classes.'
        : 'Select Review to simulate grading. The mock Worker checks deadlines here every minute. No code runs.'}
      action={<Link className="button button-secondary" to={examples ? '/lecturer/gradebook' : '/lecturer/gradebook?view=examples'}>
        {examples ? 'My gradebook' : 'View examples'}</Link>} />
    <Panel className="mock-gradebook" title={examples ? 'Sample submissions' : 'Submissions'}
      action={<Link className="text-link" to="/lecturer/gradebook?view=review">Review demo</Link>}>
      {(contexts.length > 0 || filtered) && <>
        <div className="grade-filters">
          <label className="field">Search<input type="search" placeholder="Student, assignment or class"
            value={params.get('q') ?? ''} onChange={e => update('q', e.target.value)} /></label>
          {select('room', 'Class', 'All classes', rooms)}
          {select('assignment', 'Assignment', 'All assignments', assignments)}
          {select('language', 'Language', 'All languages', new Map(Object.entries(labels)))}
          {select('risk', 'Similarity', 'All signals', new Map(Object.entries(riskLabels)))}
        </div>
        <div className="student-status" role="group" aria-label="Publication filters">
          {(Object.keys(queues) as (keyof typeof queues)[]).map(key =>
            <button key={key} type="button" aria-pressed={active === key} onClick={() => update('queue', key === 'all' ? '' : key)}>
              {queues[key]} ({counts[key]})
            </button>)}
          {filtered && <button type="button" className="text-link" onClick={() =>
            setParams(examples ? { view: 'examples' } : {}, { replace: true })}>Clear filters</button>}
        </div>
        <p className="table-footer-note" role="status">{visible.length} of {rows.length} shown. Manual review includes Viva, not submissions waiting for the deadline.</p>
      </>}
      {!examples && notice && <p role="status" className="publication-notice">{notice}</p>}
      {!examples && selected && <PublicationDialog row={selected} owner={user.username.toLowerCase()}
        close={() => setSelected(undefined)} saved={message => { setSelected(undefined); setNotice(message) }} />}
      <DataTable columns={columns} rows={visible} getRowKey={row => JSON.stringify([row.delivery, row.student_code])}
        emptyTitle={filtered && !empty ? 'No matching submissions' : 'No submissions yet'}
        emptyMessage={filtered && !empty ? 'Try another class or clear the filters.' : 'Submissions to your assignments will appear here.'} />
      {!examples && <Link className="text-link" to="/lecturer/deliveries">Class deliveries</Link>}
    </Panel>
  </>
}
