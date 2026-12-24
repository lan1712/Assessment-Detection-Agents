import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { V2Client } from '../../../app/workspace.ts'
import type { BatchProgress, Classroom, Delivery, GradebookRow, GradePreview, Schedule } from '../../../shared/api/v2/types.ts'
import { NewDelivery } from '../assignments/v2/DeliveryForm.tsx'
import { ApiError, readError } from '../../../shared/api/errors.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { DataTable } from '../../../shared/components/DataTable.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { formatDateTime } from '../../../shared/display.ts'
import { deliveryCode, filterDeliveries } from '../../../shared/delivery.ts'
import { usePageActivity } from '../../../shared/usePageActivity.ts'
import { useAction, useList } from '../assignments/v2/requests.ts'
import { InputError, schedule } from '../assignments/v2/model.ts'
import { canEdit, canGrade, confirmBody, localDeadline, needsPoll, publicationLabel, statusLabel } from './grading.ts'
import { V2Jobs } from '../jobs/V2Jobs.tsx'
import { V2Review } from './V2Review.tsx'
import '../assignments/v2/author.css'

type Props = { api: V2Client }

export default function V2Gradebook({ api, evidence, jobs, deliveries }: Props & { evidence: boolean; jobs: boolean; deliveries: boolean }) {
  const [params, navigate] = useSearchParams()
  const { value, error, reload } = useList(api.listClasses)
  const room = params.has('class') ? value?.find(item => item.id === params.get('class')) : value?.[0]
  return <>
    <PageHeader eyebrow="Lecturer workspace" title={deliveries ? 'Class deliveries' : jobs ? 'Job monitoring' : evidence ? 'Similarity & Viva' : 'Gradebook'}
      description={deliveries ? 'Schedule approved assignments and manage deadlines in your local time.'
        : jobs ? 'A completed job does not mean a grade is published.' : evidence ? 'Select a submission to compare code and review sample questions.' : 'Designated sessions use Native Judge for submission checks. Scores are simulated. Published scores are visible to students.'}
      action={<Link className="text-link" to="/lecturer/assignments">Assignments</Link>} />
    <Panel title="Select class">
      {error ? <FeedbackState kind="error" title="Classes unavailable" message={error} action={{ label: 'Retry', onClick: reload }} />
        : !value ? <FeedbackState kind="loading" title="Loading classes" message="Checking your class list…" />
        : !value.length ? <Link className="text-link" to="/lecturer/classes">Create a class first</Link>
        : <label className="field"><select aria-label="Class" value={room ? room.id : ''}
            onChange={e => navigate({ class: e.target.value })}>
            {!room && <option value="" disabled>Select an available class</option>}
            {value.map(c => <option key={c.id} value={c.id}>{c.name} · {c.id.slice(-6)}</option>)}
          </select></label>}
    </Panel>
    {room && (deliveries ? <ClassSchedule key={room.id} api={api} room={room} />
      : <Deliveries jobs={jobs} key={room.id} api={api} room={room.id} />)}
  </>
}

function useSchedule(api: V2Client, room: string) {
  const read = useCallback(async (signal: AbortSignal) => {
    const [rows, revisions] = await Promise.all([api.listDeliveries(room, signal), api.listRevisions(signal)])
    const titles = new Map(revisions.map(r => [r.revision_id, r.title + ' · v' + r.version]))
    return {
      rows: rows.filter(d => d.class_id === room).map(d => ({ ...d, title: titles.get(d.revision_id) ?? d.revision_id })),
      approved: revisions.filter(r => r.approved),
    }
  }, [api, room])
  return useList(read)
}

function ClassSchedule({ api, room }: Props & { room: Classroom }) {
  const { value, error, reload } = useSchedule(api, room.id)
  const [query, setQuery] = useState('')
  const [revision, setRevision] = useState('')
  const [editing, setEditing] = useState('')
  const [notice, setNotice] = useState('')
  const action = useAction()
  function refresh(message = '') {
    setNotice(message)
    setEditing('')
    setRevision('')
    action.clear()
    reload()
  }
  if (error) return <p role="alert">{error} <button className="text-link" onClick={reload}>Retry</button></p>
  if (!value) return <p role="status">Loading deliveries…</p>
  const { rows, approved } = value
  const current = rows.find(d => d.id === editing)
  return <>
    {notice && <p role="status">{notice}</p>}
    <Panel title="Delivery schedule" action={<button className="button button-secondary" disabled={action.busy}
      onClick={() => refresh()}>Refresh deliveries</button>}>
      <label className="field">Search assignments
        <input type="search" placeholder="Title or delivery ID" value={query} onChange={e => setQuery(e.target.value)} />
      </label>
      <DataTable rows={filterDeliveries(rows, query)} getRowKey={d => d.id}
        emptyTitle={rows.length ? 'No matching deliveries' : 'No deliveries yet'}
        emptyMessage={rows.length ? 'Try another title or delivery ID.' : 'Select an approved assignment below.'}
        columns={[
          { key: 'title', label: 'Assignment', render: d => <><strong>{d.title}</strong><span className="table-subtext">{deliveryCode(d.id)}</span></> },
          { key: 'opens', label: 'Opens', render: d => formatDateTime(d.opens_at) },
          { key: 'deadline', label: 'Deadline', render: d => formatDateTime(d.deadline_at) },
          { key: 'mode', label: 'Mode', render: d => d.mode },
          { key: 'status', label: 'Status', render: d => d.status },
          { key: 'actions', label: 'Actions', render: d => <div className="v2-actions">
            <Link className="text-link" to={'/lecturer/gradebook?class=' + room.id + '&delivery=' + d.id}>Gradebook</Link>
            {canEdit(d) && <button className="text-link" disabled={action.busy} onClick={() => {
              action.clear()
              setNotice('')
              setRevision('')
              setEditing(d.id)
            }}>Edit schedule</button>}
          </div> },
        ]} />
    </Panel>
    {current ? <>
      <Controls key={current.id} api={api} row={current} refresh={refresh} action={action}
        title={current.title + ' · ' + deliveryCode(current.id)} />
      <button className="button button-secondary" disabled={action.busy} onClick={() => {
        action.clear()
        setEditing('')
      }}>Cancel</button>
    </> : <Panel title="Assign to class" description={'Only current members of ' + room.name + ' will receive this assignment.'}>
      {!approved.length ? <Link className="text-link" to="/lecturer/assignments">Approve tests for an assignment first</Link>
        : <label className="field">Approved assignment<select value={revision} disabled={action.busy}
            onChange={e => { action.clear(); setNotice(''); setRevision(e.target.value) }}>
            <option value="">Select an assignment</option>
            {approved.map(r => <option key={r.revision_id} value={r.revision_id}>{r.title} · v{r.version} · {r.revision_id.slice(-6)}</option>)}
          </select></label>}
      {revision && <NewDelivery key={revision} api={api} room={room} action={action} revision={revision}
        repeat={rows.some(d => d.revision_id === revision)} onSaved={() => { setQuery(''); refresh('Assigned to ' + room.name + '.') }} />}
    </Panel>}
  </>
}

function Deliveries({ api, room, jobs }: Props & { room: string; jobs: boolean }) {
  const [params, navigate] = useSearchParams()
  const { value: scheduleData, error, reload } = useSchedule(api, room)
  const value = scheduleData?.rows
  const [query, setQuery] = useState('')
  const row = params.has('delivery') ? value?.find(d => d.id === params.get('delivery')) : value?.[0]
  const submission = params.get('submission')
  const [notice, setNotice] = useState<{ id: string; submission: string | null; message: string }>()
  useEffect(() => {
    if (row && !params.has('delivery')) navigate({ class: room, delivery: row.id }, { replace: true })
  }, [row, room, params, navigate])
  if (error) return <p role="alert">{error} <button className="text-link" onClick={reload}>Retry</button></p>
  if (!value) return <p role="status">Loading deliveries…</p>
  const matches = filterDeliveries(value, query)
  const selectedOutsideFilter = row && !matches.includes(row)
  return <>
    <Panel title="Assignment delivery" action={<button className="button button-secondary" onClick={() => {
      setNotice(undefined); reload()
    }}>{jobs ? 'Refresh deliveries' : 'Refresh gradebook'}</button>}>
      {!value.length ? <p>No assignments have been delivered to this class.{' '}
        <Link className="text-link" to={'/lecturer/deliveries?class=' + room}>Assign to this class</Link></p>
        : <>
          <div className="v2-options">
            {!jobs && <label className="field">Search assignments
              <input type="search" placeholder="Title or delivery ID" value={query}
                onChange={e => setQuery(e.target.value)} />
            </label>}
            <label className="field">Assignment<select aria-label="Assignment" value={row?.id ?? ''}
              onChange={e => {
                setNotice(undefined)
                setQuery('')
                navigate({ class: room, delivery: e.target.value })
              }}>
              {!row && <option disabled value="">Select an available delivery</option>}
              {selectedOutsideFilter && <option disabled value={row.id}>Current: {row.title} · {deliveryCode(row.id)}</option>}
              {matches.map(d => <option key={d.id} value={d.id}>{d.title} · {formatDateTime(d.deadline_at)} · {deliveryCode(d.id)}</option>)}
            </select></label>
          </div>
          {query && <div className="v2-actions">
            <span role="status">{matches.length ? matches.length + ' of ' + value.length + ' assignments' : 'No matching assignments.'}
              {selectedOutsideFilter && ' The current assignment is still displayed below.'}</span>
            <button type="button" className="text-link" onClick={() => setQuery('')}>Clear search</button>
          </div>}
        </>}
      {notice && notice.id === row?.id && notice.submission === submission && <p role="status">{notice.message}</p>}
    </Panel>
    {row && jobs && <V2Jobs key={row.id} api={api} room={room} delivery={row.id} />}
    {row && !jobs && <Board api={api} key={row.id} row={row} refresh={message => { setNotice({ id: row.id, submission, message }); reload() }} />}
  </>
}

type BoardProps = Props & { row: Delivery; refresh: (message: string) => void }
type Snapshot = { rows: GradebookRow[]; progress?: BatchProgress }

function Board({ api, row, refresh }: BoardProps) {
  const activity = usePageActivity()
  const [params] = useSearchParams()
  const [data, setData] = useState<Snapshot>()
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => {
    if (activity !== 'active') return
    const controller = new AbortController()
    const { signal } = controller
    let timer: number | undefined
    async function read(remaining: number) {
      try {
        const frozen = row.status === 'GRADING' || row.status === 'COMPLETED'
        const [rows, progress] = await Promise.all([api.gradebook(row.id, signal),
          frozen ? api.getBatch(row.id, signal) : undefined])
        if (signal.aborted) return
        if (progress && progress.batch.delivery_id !== row.id) throw new Error()
        setError('')
        setData({ rows, progress })
        if (progress && remaining && needsPoll(progress.status, rows))
          timer = window.setTimeout(() => void read(remaining - 1), 3000)
      } catch (cause) {
        if (!signal.aborted) setError(readError(cause))
      }
    }
    void read(20)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [api, row, activity])
  if (!data && activity === 'offline') return <p role="status">Offline. The gradebook will refresh when you reconnect.</p>
  if (error) return <FeedbackState kind="error" title="Gradebook unavailable" message={error}
    action={{ label: 'Try again', onClick: () => refresh('') }} />
  if (!data) return <FeedbackState kind="loading" title="Loading submissions" message="Checking the latest grading status…" />
  const { rows, progress } = data
  const base = '?class=' + row.class_id + '&delivery=' + row.id
  if (params.has('submission')) {
    const selected = rows.find(item => item.submission_id === params.get('submission'))
    return <>
      <Link className="text-link" to={base}>Back to submissions</Link>
      {selected ? <V2Review key={[selected.submission_id, selected.revision, selected.status].join(':')}
        api={api} delivery={row.id} row={selected} rows={rows} refresh={refresh} />
        : <p role="alert">Submission not found in this delivery.</p>}
    </>
  }
  const filtered = rows.filter(r => r.student_code.toLowerCase().includes(search.trim().toLowerCase()))
  return <>
    {progress ? <Panel title="Grading progress" action={<Link className="text-link" to={'/lecturer/jobs' + base}>View jobs</Link>} description={'Closed ' + formatDateTime(progress.batch.closed_at)}>
      <p role="status"><strong>{progress.status.replaceAll('_', ' ')}</strong> · {progress.batch.accepted_count} accepted · {progress.published} published · {progress.blocked} blocked</p>
      {rows.some(r => r.status === 'WAITING_DEADLINE') &&
        <p>Scores waiting for the deadline are not visible to students. Refresh after the deadline.</p>}
    </Panel> : <Controls api={api} row={row} refresh={refresh} count={rows.length} />}
    <Panel title={'Submissions (' + rows.length + ')'} description="Risk, proposed scores and similarity percentages are simulated."
      action={<label className="field">Student code
      <input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>}>
      <DataTable rows={filtered} getRowKey={r => r.submission_id}
        emptyTitle={rows.length ? 'No matching students' : 'No submissions yet'}
        emptyMessage={rows.length ? 'Check the student code.' : 'Refresh after a student submits.'}
        columns={[
          { key: 'student', label: 'Student code', render: r => r.student_code },
          { key: 'language', label: 'Language', render: r => r.language === 'cpp' ? 'C++' : 'Python' },
          { key: 'status', label: 'Status', render: r => <>{statusLabel[r.status]}{r.blocker_code && <div>{r.blocker_code}</div>}</> },
          { key: 'risk', label: 'Risk', render: r => r.risk ?? (r.reason === 'NO_PEER' ? 'No peer' : '—') },
          { key: 'proposed', label: 'Proposed', render: r => r.proposed_score ?? '—' },
          { key: 'review', label: 'Similarity & Viva', render: r =>
            <Link className="text-link" to={base + '&submission=' + r.submission_id}>
              {r.max_similarity !== undefined ? r.max_similarity + '% · ' : ''}Review
            </Link> },
          { key: 'final', label: 'Published score', render: r => r.status === 'PUBLISHED'
            ? <>{r.final_score ?? '—'}<span className="table-subtext">{publicationLabel(r)}</span></> : '—' },
        ]} />
    </Panel>
  </>
}

function Controls({ api, row, refresh, count, title, action: sharedAction }: BoardProps & {
  count?: number; title?: string; action?: ReturnType<typeof useAction>
}) {
  const ownAction = useAction()
  const action = sharedAction ?? ownAction
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const [deadline, setDeadline] = useState(() => localDeadline(row.deadline_at))
  const [mode, setMode] = useState<Schedule['mode']>(row.mode)
  const [preview, setPreview] = useState<GradePreview>()
  const [locked, setLocked] = useState(false)
  const changed = deadline !== localDeadline(row.deadline_at) || mode !== row.mode

  async function mutate(write: () => Promise<void>, success: string) {
    setLocked(true)
    try {
      await write()
      if (mounted.current) refresh(success)
    } catch (cause) {
      setPreview(undefined)
      throw new InputError(cause instanceof ApiError && cause.status === 409
        ? 'The delivery has changed. Refresh before trying again.'
        : 'Update not confirmed. Refresh to check the server before trying again.')
    }
  }

  return <Panel title={title ?? 'Grading schedule'} description={row.status + ' · ' + row.mode + ' · Due ' + formatDateTime(row.deadline_at)}>
    <fieldset className="v2-author" disabled={action.busy || locked}>
      {canEdit(row) && !preview && <div className="v2-options">
        <label className="field">Deadline (local time)<input type="datetime-local" step="1" value={deadline}
          onChange={e => { action.clear(); setDeadline(e.target.value) }} /></label>
        <label className="field">Grading mode<select aria-label="Grading mode" value={mode}
          onChange={e => { action.clear(); setMode(e.target.value as Schedule['mode']) }}>
          <option value="AUTO">Automatic at deadline</option><option value="MANUAL">Manual</option>
        </select></label>
      </div>}
      {preview && count !== undefined ? <>
        <strong>{preview.title} · {preview.class_name}</strong>
        <p>{preview.received} of {preview.eligible} students submitted. Confirming closes submissions immediately for the entire class. This cannot be undone.</p>
        <div className="v2-actions">
          <button className="button button-primary" onClick={() => action.run(async () => {
            const body = confirmBody(row, preview, count)
            await mutate(async () => {
              const batch = await api.gradeNow(row.id, body, crypto.randomUUID())
              if (batch.delivery_id !== row.id) throw new Error()
            }, 'Grading batch accepted.')
          })}>Confirm and close submissions</button>
          <button className="button button-secondary" onClick={() => setPreview(undefined)}>Cancel</button>
        </div>
      </> : <div className="v2-actions">
        {canEdit(row) && <button className="button button-secondary" disabled={!changed} onClick={() => action.run(async () => {
          if (!canEdit(row)) throw new InputError('This schedule has closed. Refresh to see the latest status.')
          const { deadline_at } = schedule(row.opens_at, deadline)
          await mutate(async () => {
            const updated = await api.changeSchedule(row.id, { revision: row.revision, deadline_at, mode })
            if (updated.id !== row.id) throw new Error()
          }, 'Schedule updated.')
        })}>Save schedule</button>}
        {count !== undefined && <button className="button button-primary" disabled={!canGrade(row, count) || changed} onClick={() => action.run(async () => {
          const next = await api.previewGrade(row.id)
          try { confirmBody(row, next, count) }
          catch { throw new InputError('Submission count or delivery changed. Refresh the gradebook for a new preview.') }
          setPreview(next)
        })}>Grade Now</button>}
        {count !== undefined && changed && <span>Save the schedule or refresh before grading.</span>}
      </div>}
    </fieldset>
    {action.busy && <p role="status">Checking delivery…</p>}
    {action.error && <p role="alert" className="field-error">{action.error}</p>}
  </Panel>
}
