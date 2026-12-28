import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import type { V2Client } from '../../../app/workspace.ts'
import type { Classroom, Delivery, GradePreview, Schedule } from '../../../shared/api/v2/types.ts'
import { DeliveryDialog } from '../assignments/v2/DeliveryDialog.tsx'
import { ClassPicker } from '../../classes/ClassPicker.tsx'
import { ClassModal } from '../../classes/ClassModal.tsx'
import { ApprovedAssignments, DeliverySchedule } from './DeliverySchedule.tsx'
import { ApiError } from '../../../shared/api/errors.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { SubmissionList, initialFilter, type SubmissionFilter } from './SubmissionList.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { formatDateTime } from '../../../shared/display.ts'
import { deliveryCode, filterDeliveries } from '../../../shared/delivery.ts'
import { useGradebook } from './useGradebook.ts'
import { useSelectorList } from './useSelectorList.ts'
import { useAction } from '../assignments/v2/requests.ts'
import { InputError, schedule } from '../assignments/v2/model.ts'
import { canEdit, canGrade, confirmBody, localDeadline } from './grading.ts'
import { V2Jobs } from '../jobs/V2Jobs.tsx'
import { V2Review } from './V2Review.tsx'
import '../assignments/v2/author.css'

type Props = { api: V2Client }
type ReviewHistory = { history: Map<string, SubmissionFilter> }

export default function V2Gradebook({ api, evidence, jobs, deliveries }: Props & { evidence: boolean; jobs: boolean; deliveries: boolean }) {
  const [params, navigate] = useSearchParams()
  const view = deliveries ? 'deliveries' : jobs ? 'jobs' : evidence ? 'similarity-viva' : 'gradebook'
  const { value, error, reload } = useSelectorList(api.listClasses, view)
  useEffect(() => api.onClassesChange(reload), [api, reload])
  // Keep student searches in this workspace only, out of URLs and browser history.
  const [history] = useState(() => new Map<string, SubmissionFilter>())
  const missingClass = params.has('submission') && !params.get('class')
  const room = missingClass ? undefined : params.has('class') ? value?.find(item => item.id === params.get('class')) : value?.[0]
  return <>
    <PageHeader eyebrow="Lecturer workspace" title={deliveries ? 'Class deliveries' : jobs ? 'Job monitoring' : evidence ? 'Similarity & Viva' : 'Gradebook'}
      description={deliveries ? 'Schedule approved assignments and manage deadlines in your local time.'
        : jobs ? 'A completed job does not mean a grade is published.' : evidence ? 'Select a submission to compare code and review sample questions.' : 'Designated sessions use Native Judge for submission checks. Scores are simulated. Published scores are visible to students.'}
      action={<Link className="text-link" to="/lecturer/assignments">Assignments</Link>} />
    <Panel title="Select class">
      {missingClass && <p role="alert">Incomplete review link. Select a class and assignment.</p>}
      {error ? <FeedbackState kind="error" title="Classes unavailable" message={error} action={{ label: 'Retry', onClick: reload }} />
        : !value ? <FeedbackState kind="loading" title="Loading classes" message="Checking your class list…" />
        : !value.length ? <Link className="text-link" to="/lecturer/classes">Create a class first</Link>
        : <ClassPicker rooms={value} current={params.get('class') ?? room?.id}
            onSelect={id => navigate({ class: id })} />}
    </Panel>
    {room && <ScheduleSelector api={api} room={room} view={view} history={history} />}
  </>
}

function scheduleExpiry(rows: Delivery[], started: number) {
  let until = started + 15_000
  for (const row of rows) {
    for (const at of [Date.parse(row.opens_at), Date.parse(row.deadline_at)]) {
      if (at > started && at < until) until = at
    }
  }
  return until
}

function useSchedule(api: V2Client, room: string, view: string) {
  const read = useCallback((signal: AbortSignal) => api.listDeliveries(room, signal), [api, room])
  const schedule = useSelectorList(read, view, scheduleExpiry)
  const revisions = useSelectorList(api.listRevisions, view + room)
  useEffect(() => api.onRevisionsChange(revisions.reload), [api, revisions.reload])
  useEffect(() => api.onScheduleChange(room, schedule.reload), [api, room, schedule.reload])
  const value = useMemo(() => {
    if (!schedule.value) return
    const titles = new Map(revisions.value?.map(r => [r.revision_id, r.title + ' · v' + r.version]))
    return {
      rows: schedule.value.filter(d => d.class_id === room).map(d => ({ ...d, title: titles.get(d.revision_id) ?? d.revision_id })),
      approved: revisions.value?.filter(r => r.approved),
    }
  }, [schedule.value, revisions.value, room])
  return { value, error: schedule.error, reload: schedule.reload, revisions }
}

type Selector = ReturnType<typeof useSchedule>

function ScheduleSelector({ api, room, view, history }: Props & ReviewHistory & { room: Classroom; view: string }) {
  const selection = useSchedule(api, room.id, view)
  const { revisions } = selection
  return <>
    {revisions.error && <p role="alert">Assignment titles unavailable. {revisions.error}{' '}
      <button type="button" className="text-link" onClick={revisions.reload}>Retry titles</button></p>}
    {view === 'deliveries' ? <ClassSchedule key={room.id} api={api} room={room} selection={selection} />
      : <Deliveries history={history} jobs={view === 'jobs'} key={view + room.id} api={api} room={room.id} selection={selection} />}
  </>
}

function ClassSchedule({ api, room, selection }: Props & { room: Classroom; selection: Selector }) {
  const { value, error, reload, revisions } = selection
  const [filter, setFilter] = useState({ query: '', page: 1 })
  const [revision, setRevision] = useState('')
  const [editing, setEditing] = useState('')
  const [notice, setNotice] = useState('')
  const action = useAction()
  function reset(message = '', recover = false) {
    setNotice(message)
    setEditing('')
    setRevision('')
    action.clear()
    if (recover) reload()
  }
  const selected = value?.approved?.find(r => r.revision_id === revision)
  const current = value?.rows.find(d => d.id === editing)
  // A late change can invalidate a draft while the confirmation dialog is open.
  useEffect(() => {
    if ((revision && !selected) || (editing && !current)) {
      setRevision('')
      setEditing('')
      setNotice('The schedule or assignment list changed. Review it before continuing.')
    }
  }, [revision, selected, editing, current])
  const receipt = notice && <p className="delivery-notice" role="status">{notice}</p>
  if (error) return <>{receipt}<FeedbackState kind="error" title="Could not load the delivery schedule"
    message={error} action={{ label: 'Retry', onClick: reload }} /></>
  if (!value) return <>{receipt}<p role="status">Loading deliveries…</p></>
  const { rows, approved } = value
  return <>
    {receipt}
    <DeliverySchedule rows={rows} filter={filter} setFilter={setFilter} reload={() => { reset(); reload(); revisions.reload() }}
      edit={id => { reset(); setEditing(id) }} />
    <ApprovedAssignments room={room} approved={approved} failed={!!revisions.error}
      choose={id => { reset(); setRevision(id) }} />
    {selected && <DeliveryDialog api={api} room={room} revision={selected.revision_id}
      title={selected.title + ' · v' + selected.version} repeat={rows.some(d => d.revision_id === selected.revision_id)}
      close={() => reset()} check={() => reset('', true)} saved={() => {
        setFilter({ query: '', page: 1 })
        reset('Assigned to ' + room.name + '.')
      }} />}
    {current && <ClassModal title="Edit schedule" busy={action.busy} close={() => reset()}>
      <Controls key={current.id} api={api} row={current} refresh={reset} action={action}
        title={current.title + ' · ' + deliveryCode(current.id)} />
    </ClassModal>}
  </>
}

function Deliveries({ api, room, jobs, selection, history }: Props & ReviewHistory & { room: string; jobs: boolean; selection: Selector }) {
  const [params, navigate] = useSearchParams()
  const { value: scheduleData, error, reload } = selection
  const value = scheduleData?.rows
  const [query, setQuery] = useState('')
  const missingDelivery = params.has('submission') && !params.get('delivery')
  const row = missingDelivery ? undefined : params.has('delivery') ? value?.find(d => d.id === params.get('delivery')) : value?.[0]
  const submission = params.get('submission')
  const selectedId = params.get('delivery')
  const { state, key } = useLocation()
  const [filter, setFilter] = useState(initialFilter)
  useLayoutEffect(() => {
    if (!submission) return
    const base = '?class=' + room + '&delivery=' + selectedId
    const saved = history.get(key) ?? (state?.fromSubmissions === base ? filter : initialFilter)
    history.set(key, saved)
    setFilter({ ...saved, review: { id: submission, index: state?.rowIndex ?? saved.offset } })
  }, [submission, selectedId, room, state, key, history])
  useLayoutEffect(() => {
    if (!submission) setFilter(initialFilter)
  }, [selectedId])
  const [notice, setNotice] = useState<{ id: string; submission: string | null; message: string }>()
  useEffect(() => {
    if (row && !params.has('delivery')) navigate({ class: room, delivery: row.id }, { replace: true })
  }, [row, room, params, navigate])
  const receipt = notice && notice.id === params.get('delivery') && notice.submission === submission &&
    <p role="status">{notice.message}</p>
  if (error) return <>{receipt}<p role="alert">{error} <button className="text-link" onClick={reload}>Retry</button></p></>
  if (!value) return <>{receipt}<p role="status">Loading deliveries…</p></>
  const matches = filterDeliveries(value, query)
  const selectedOutsideFilter = row && !matches.includes(row)
  return <>
    <Panel title="Assignment delivery" action={<button className="button button-secondary" onClick={() => {
      setNotice(undefined); reload()
    }}>{jobs ? 'Refresh deliveries' : 'Refresh gradebook'}</button>}>
      {missingDelivery && <p role="alert" className="field-error">Incomplete review link. Select an assignment.</p>}
      {!missingDelivery && params.has('delivery') && !row && <p role="alert" className="field-error">Delivery no longer available. Select another assignment.</p>}
      {!value.length ? <p>No assignments have been delivered to this class.{' '}
        <Link className="text-link" to={'/lecturer/deliveries?class=' + room}>Assign to this class</Link></p>
        : <>
          <div className="v2-options">
            <label className="field">Search assignments
              <input type="search" placeholder="Title or delivery ID" value={query}
                onChange={e => setQuery(e.target.value)} />
            </label>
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
    {row && !jobs && <Board api={api} key={row.id} row={row} filter={filter} setFilter={setFilter}
      refresh={(message, recover) => {
        setNotice({ id: row.id, submission, message })
        if (recover) reload()
      }} />}
  </>
}

type BoardProps = Props & { row: Delivery; refresh: (message: string, recover?: boolean) => void }

function Board({ api, row, refresh, filter, setFilter }: BoardProps & {
  filter: SubmissionFilter; setFilter: (next: SubmissionFilter) => void
}) {
  const [params] = useSearchParams()
  const { state } = useLocation()
  const navigate = useNavigate()
  const { data, error, reload, activity } = useGradebook(api, row)
  const backLink = useRef<HTMLAnchorElement>(null)
  const reviewing = params.get('submission')
  // A failed acknowledgement must survive opening another review and coming back.
  // A deliberate schedule refresh remounts the board with a fresh server snapshot.
  const [failures, setFailures] = useState<Record<string, string>>({})
  const target = reviewing ?? 'grade-now'
  const guard = {
    warning: failures[target],
    fail: (message: string) => setFailures(previous => ({ ...previous, [target]: message })),
  }
  const ready = !!data
  useLayoutEffect(() => {
    if (reviewing && ready && state?.fromSubmissions) {
      backLink.current?.focus({ preventScroll: true })
      backLink.current?.scrollIntoView({ block: 'start' })
    }
  }, [reviewing, ready, state])
  if (!data && activity === 'offline') return <p role="status">Offline. The gradebook will refresh when you reconnect.</p>
  if (error) return <FeedbackState kind="error" title="Gradebook unavailable" message={error}
    action={{ label: 'Try again', onClick: reload }} />
  if (!data) return <FeedbackState kind="loading" title="Loading submissions" message="Checking the latest grading status…" />
  const { rows, progress } = data
  const base = '?class=' + row.class_id + '&delivery=' + row.id
  if (params.has('submission')) {
    const selected = rows.find(item => item.submission_id === params.get('submission'))
    return <>
      <Link ref={backLink} className="text-link review-back" replace to={base} onClick={event => {
        if (state?.fromSubmissions !== base || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        navigate(-1)
      }}>Back to submissions</Link>
      {selected ? <V2Review key={[selected.submission_id, selected.revision, selected.status].join(':')}
        api={api} delivery={row.id} row={selected} rows={rows} refresh={refresh} guard={guard} />
        : <p role="alert">Submission not found in this delivery.</p>}
    </>
  }
  return <>
    {progress ? <Panel title="Grading progress" action={<Link className="text-link" to={'/lecturer/jobs' + base}>View jobs</Link>} description={'Closed ' + formatDateTime(progress.batch.closed_at)}>
      <p role="status"><strong>{progress.status.replaceAll('_', ' ')}</strong> · {progress.batch.accepted_count} accepted · {progress.published} published · {progress.blocked} blocked</p>
      {data.paused && <p role="status">Automatic updates paused. Refresh the gradebook to check progress.</p>}
      {rows.some(r => r.status === 'WAITING_DEADLINE') &&
        <p>Scores waiting for the deadline are not visible to students. Refresh after the deadline.</p>}
    </Panel> : <Controls api={api} row={row} refresh={refresh} count={rows.length} guard={guard} />}
    <SubmissionList rows={rows} base={base} filter={filter} setFilter={setFilter} />
  </>
}

function Controls({ api, row, refresh, count, title, action: sharedAction, guard }: BoardProps & {
  guard?: { warning?: string; fail: (message: string) => void }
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
  const previewRequest = useRef<AbortController | null>(null)
  useEffect(() => () => previewRequest.current?.abort(), [])
  const [preview, setPreview] = useState<GradePreview>()
  const [writing, setWriting] = useState(false)
  const locked = writing || !!guard?.warning
  const changed = deadline !== localDeadline(row.deadline_at) || mode !== row.mode

  function checkPreview(next: GradePreview, total: number) {
    try { return confirmBody(row, next, total) }
    catch {
      setPreview(undefined)
      throw new InputError('Submission count or delivery changed. Refresh the gradebook for a new preview.')
    }
  }

  async function mutate(write: () => Promise<void>, success: string, scheduleChange = false) {
    setWriting(true)
    try {
      await write()
      if (mounted.current) refresh(success)
    } catch (cause) {
      if (scheduleChange) {
        if (mounted.current) refresh(cause instanceof ApiError && cause.status === 409
          ? 'The schedule changed. Review the latest schedule before editing again.'
          : 'Update not confirmed. Review the latest schedule before trying again.', true)
        return
      }
      setPreview(undefined)
      guard?.fail(cause instanceof ApiError && cause.status === 409
        ? 'The delivery has changed. Refresh before trying again.'
        : 'Update not confirmed. Refresh to check the server before trying again.')
    }
  }

  return <Panel title={title ?? 'Grading schedule'} description={row.status + ' · ' + row.mode + ' · Due ' + formatDateTime(row.deadline_at)}>
    <fieldset className="v2-author" disabled={(action.busy && !preview) || locked}>
      {canEdit(row) && !preview && <div className="v2-options">
        <label className="field">Deadline (local time)<input type="datetime-local" step="1" value={deadline}
          onChange={e => { action.clear(); setDeadline(e.target.value) }} /></label>
        <label className="field">Grading mode<select aria-label="Grading mode" value={mode}
          onChange={e => { action.clear(); setMode(e.target.value as Schedule['mode']) }}>
          <option value="AUTO">Automatic at deadline</option><option value="MANUAL">Manual</option>
        </select></label>
      </div>}
      {preview && !guard?.warning && count !== undefined ? <ClassModal title="Start grading?" busy={writing} close={() => setPreview(undefined)}>
        <div className="grade-confirm">
          <strong>{preview.title} · {preview.class_name}</strong>
          <p>{preview.received} of {preview.eligible} students submitted. Confirming closes submissions immediately for the entire class. This cannot be undone.</p>
          <div className="class-dialog-actions">
            <button type="button" data-initial className="button button-secondary" disabled={locked} onClick={() => setPreview(undefined)}>Cancel</button>
            <button type="button" className="button button-primary" disabled={locked} onClick={() => action.run(async () => {
              const body = checkPreview(preview, count)
              await mutate(async () => {
                await api.gradeNow(row.id, body, crypto.randomUUID(), row.class_id, preview.received)
              }, 'Grading batch accepted.')
            })}>Confirm and close submissions</button>
          </div>
        </div>
      </ClassModal> : <div className="v2-actions">
        {canEdit(row) && <button className={'button ' + (count === undefined ? 'button-primary' : 'button-secondary')} disabled={!changed} onClick={() => action.run(async () => {
          if (!canEdit(row)) throw new InputError('This schedule has closed. Refresh to see the latest status.')
          const { deadline_at } = schedule(row.opens_at, deadline)
          await mutate(async () => {
            const updated = await api.changeSchedule(row.id, { revision: row.revision, deadline_at, mode })
            if (updated.id !== row.id || updated.class_id !== row.class_id || updated.revision_id !== row.revision_id) throw new Error()
          }, 'Schedule updated.', true)
        })}>Save schedule</button>}
        {count !== undefined && <button className="button button-primary" disabled={!canGrade(row, count) || changed} onClick={() => action.run(async () => {
          const controller = new AbortController()
          previewRequest.current = controller
          const next = await api.previewGrade(row.id, controller.signal)
          if (controller.signal.aborted) return
          checkPreview(next, count)
          setPreview(next)
        })}>Grade Now</button>}
        {count === undefined && <button type="button" className="button button-secondary" onClick={() => refresh('')}>Cancel</button>}
        {count !== undefined && changed && <span>Save the schedule or refresh before grading.</span>}
      </div>}
    </fieldset>
    {action.busy && <p role="status">Checking delivery…</p>}
    {(guard?.warning || action.error) && <p role="alert" className="field-error">{guard?.warning || action.error}</p>}
  </Panel>
}
