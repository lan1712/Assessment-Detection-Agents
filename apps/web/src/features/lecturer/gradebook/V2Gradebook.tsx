import { pageOf } from '../../../shared/assignmentSearch.tsx'
import { useTimeZone } from '../../../i18n/TimeZoneProvider.tsx'
import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import type { V2Client } from '../../../app/workspace.ts'
import type { Classroom, Delivery, GradebookRow, GradePreview, Schedule } from '../../../shared/api/v2/types.ts'
import { DeliveryDialog } from '../assignments/v2/DeliveryDialog.tsx'
import { ClassPicker } from '../../classes/ClassPicker.tsx'
import { ClassModal } from '../../classes/ClassModal.tsx'
import { ApprovedAssignments, DeliverySchedule, type ScheduleFilter } from './DeliverySchedule.tsx'
import { ApiError, readError } from '../../../shared/api/errors.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { SubmissionList, initialFilter, type SubmissionFilter } from './SubmissionList.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { deliveryCode, filterDeliveries } from '../../../shared/delivery.ts'
import { useGradebook, type GradebookGuard } from './useGradebook.ts'
import { useSelectorList } from './useSelectorList.ts'
import { useAction } from '../assignments/v2/requests.ts'
import { InputError, schedule } from '../assignments/v2/model.ts'
import { canEdit, canGrade, confirmBody, localDeadline } from './grading.ts'
import { V2Jobs, type JobView } from '../jobs/V2Jobs.tsx'
import { reviewMessage, type ReviewReceipt } from './reviewModel.ts'
import { V2Review } from './V2Review.tsx'
import '../assignments/v2/author.css'

type Props = { api: V2Client }
type ReviewHistory = { history: Map<string, SubmissionFilter> }
type ScheduleHistory = { schedules: Map<string, { filter: ScheduleFilter; scrollY: number }> }

export default function V2Gradebook({ api, evidence, jobs, deliveries }: Props & { evidence: boolean; jobs: boolean; deliveries: boolean }) {
  const { ui } = useLanguage()
  const [params, navigate] = useSearchParams()
  const { state } = useLocation()
  // A detail opened from the other workspace retains its selector and board.
  const origin = params.has('submission') && state?.origin
  const view = deliveries ? 'deliveries' : jobs ? 'jobs' : (origin === 'gradebook' || origin === 'similarity-viva') ? String(origin) : evidence ? 'similarity-viva' : 'gradebook'
  const { value, error, reload } = useSelectorList(api.listClasses, view)
  useEffect(() => api.onClassesChange(reload), [api, reload])
  // Keep student searches in this workspace only, out of URLs and browser history.
  const [history] = useState(() => new Map<string, SubmissionFilter>())
  const [schedules] = useState<ScheduleHistory['schedules']>(() => new Map())
  const missingClass = params.has('submission') && !params.get('class')
  const room = missingClass ? undefined : params.has('class') ? value?.find(item => item.id === params.get('class')) : value?.[0]
  const picker = value?.length ? <ClassPicker rooms={value} current={params.get('class') ?? room?.id}
    schedule={deliveries && !!room} onSelect={id => navigate({ class: id })} /> : null
  return <>
    {(!room || (!deliveries && !jobs)) && <>
    {jobs ? <JobsHeader /> :
    <PageHeader eyebrow={ui('Lecturer workspace')} title={deliveries ? ui('Class deliveries') : evidence ? ui('Similarity & Viva') : ui('Gradebook')}
      description={deliveries ? ui('Schedule approved assignments and manage deadlines.')
        : evidence ? ui('Select a submission to compare code and review sample questions.') : ui('Designated sessions use Native Judge for submission checks. Scores are simulated. Published scores are visible to students.')}
      />}
    {!room && <Panel title={ui('Select class')}>
      {missingClass && <p role="alert">{ui('Incomplete review link. Select a class and assignment.')}</p>}
      {error ? <FeedbackState kind="error" title={ui('Classes unavailable')} message={ui(error)} action={{ label: ui('Retry'), onClick: reload }} />
        : !value ? <FeedbackState kind="loading" title={ui('Loading classes')} message={ui('Checking your class list…')} />
        : !value.length ? <Link className="text-link" to="/lecturer/classes">{ui('Create a class first')}</Link>
        : picker}
    </Panel>}
    </>}
    {room && <ScheduleSelector api={api} room={room} view={view} history={history} schedules={schedules} picker={picker} />}
  </>
}

function JobsHeader({ row }: { row?: Delivery }) {
  const { ui } = useLanguage()
  return <PageHeader eyebrow={ui('Lecturer workspace')} title={ui('Job monitoring')}
    description={ui('A completed job does not mean a grade is published.')}
    action={row && <Link className="text-link" to={'/lecturer/gradebook?' +
      new URLSearchParams({ class: row.class_id, delivery: row.id })}>{ui('Open gradebook')} ↗</Link>} />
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
  useEffect(() => api.onScheduleChange(room, schedule.reload, 'both'), [api, room, schedule.reload])
  const value = useMemo(() => {
    if (!schedule.value) return
    const titles = new Map(revisions.value?.map(r => [r.revision_id, r]))
    return {
      rows: schedule.value.filter(d => d.class_id === room).map(d => {
        const revision = titles.get(d.revision_id)
        return { ...d, assignment: revision?.title, version: revision?.version,
          title: revision ? revision.title + ' · v' + revision.version : d.revision_id }
      }),
      approved: revisions.value?.filter(r => r.approved),
    }
  }, [schedule.value, revisions.value, room])
  return { value, error: schedule.error, reload: schedule.reload, revisions }
}

type Selector = ReturnType<typeof useSchedule>

function ScheduleSelector({ api, room, view, history, schedules, picker }: Props & ReviewHistory & ScheduleHistory & { room: Classroom; view: string; picker: ReactNode }) {
  const { ui } = useLanguage()
  const entry = useLocation().key + ':' + room.id
  const selection = useSchedule(api, room.id, view)
  const { revisions } = selection
  return <>
    {view !== 'deliveries' && revisions.error && <p role="alert">{ui('Assignment titles unavailable.')} {ui(revisions.error)}{' '}
      <button type="button" className="text-link" onClick={revisions.reload}>{ui('Retry titles')}</button></p>}
    {view === 'deliveries' ? <ClassSchedule key={entry} entry={entry} schedules={schedules} api={api} room={room} selection={selection} picker={picker} />
      : <Deliveries picker={picker} history={history} jobs={view === 'jobs'} key={(view === 'jobs' ? 'gradebook' : view) + room.id} api={api} room={room.id} selection={selection} />}
  </>
}

function useSchedulePosition(schedules: ScheduleHistory['schedules'], entry: string, ready: boolean) {
  const [saved] = useState(() => schedules.get(entry))
  const [filter, setFilter] = useState<ScheduleFilter>(() => saved?.filter ?? { query: '', page: 1, status: '' })
  const pending = useRef(saved?.scrollY)

  // Capture before the table is removed. Never put searches in the URL or browser state.
  useLayoutEffect(() => () => {
    schedules.delete(entry)
    schedules.set(entry, { filter, scrollY: pending.current ?? window.scrollY })
    if (schedules.size > 50) schedules.delete(schedules.keys().next().value!)
  }, [entry, filter, schedules])

  useEffect(() => {
    if (!ready || pending.current === undefined) return
    // AppShell first moves focus to main and resets scroll on route changes.
    const frame = window.requestAnimationFrame(() => {
      const y = pending.current
      if (y !== undefined && y !== window.scrollY) window.scrollTo(0, y)
      pending.current = undefined
    })
    return () => window.cancelAnimationFrame(frame)
  }, [ready])
  function changeFilter(next: ScheduleFilter) {
    pending.current = undefined
    setFilter(next)
  }
  return { filter, setFilter: changeFilter }
}

function ClassSchedule({ api, room, selection, picker, entry, schedules }: Props & ScheduleHistory & {
  room: Classroom; selection: Selector; picker: ReactNode; entry: string
}) {
  const { ui } = useLanguage()
  const { value, error, reload, revisions } = selection
  const { filter, setFilter } = useSchedulePosition(schedules, entry, !!value && !!(revisions.value || revisions.error))
  const [choosing, setChoosing] = useState(false)
  const [revision, setRevision] = useState('')
  const [editing, setEditing] = useState('')
  const [notice, setNotice] = useState('')
  const action = useAction()
  function reset(message = '', recover = false) {
    setChoosing(false)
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
    if ((choosing && !value?.approved) || (revision && !selected) || (editing && !current)) {
      setChoosing(false)
      setRevision('')
      setEditing('')
      setNotice('The schedule or assignment list changed. Review it before continuing.')
    }
  }, [choosing, value?.approved, revision, selected, editing, current])
  const header = <PageHeader title={ui('Class deliveries')} description={ui('Schedule approved assignments and manage deadlines.')}
    action={<button type="button" className="button button-primary delivery-assign-trigger" aria-label={ui('Assign')} aria-haspopup="dialog"
      disabled={!value?.approved || action.busy} onClick={() => { reset(); setChoosing(true) }}>
      {ui('Assign')}
    </button>} />
  const receipt = notice && <p className="delivery-notice" role="status">{ui(notice)}</p>
  if (!value) return <>{header}{receipt}{picker}{error
    ? <FeedbackState kind="error" title={ui('Could not load the delivery schedule')}
        message={ui(error)} action={{ label: ui('Retry'), onClick: reload }} />
    : <p role="status">{ui('Loading deliveries…')}</p>}</>
  const { rows, approved } = value
  return <div className="delivery-workspace">
    {header}
    {receipt}
    {revisions.error && <p className="delivery-notice" role="alert">{ui('Assignment titles unavailable.')} {ui(revisions.error)}{' '}
      <button type="button" className="text-link" onClick={revisions.reload}>{ui('Retry titles')}</button></p>}
    <DeliverySchedule rows={rows} picker={picker} room={room} filter={filter} setFilter={setFilter}
      reload={() => { reset(); reload(); revisions.reload() }} edit={id => { reset(); setEditing(id) }} />
    {choosing && approved && <ApprovedAssignments room={room} approved={approved} rows={rows}
      close={() => setChoosing(false)} choose={id => { reset(); setRevision(id) }} />}
    {selected && <DeliveryDialog api={api} room={room} revision={selected.revision_id}
      title={selected.title + ' · v' + selected.version} repeat={rows.some(d => d.revision_id === selected.revision_id)}
      back={() => { reset(); setChoosing(true) }}
      close={() => reset()} check={() => reset('', true)} unconfirmed={message => reset(message)} saved={() => {
        setFilter({ query: '', page: 1, status: '' })
        reset('Assigned to ' + room.name + '.')
      }} />}
    {current && <ClassModal title={ui('Edit schedule')} busy={action.busy} close={() => reset()}>
      <Controls key={current.id} api={api} row={current} refresh={reset} action={action}
        title={current.title + ' · ' + deliveryCode(current.id)} />
    </ClassModal>}
  </div>
}

function Deliveries({ api, room, jobs, selection, history, picker }: Props & ReviewHistory & { picker: ReactNode; room: string; jobs: boolean; selection: Selector }) {
  const { formatDateTime } = useTimeZone()
  const { ui } = useLanguage()
  const [params, navigate] = useSearchParams()
  const { value: scheduleData, error, reload } = selection
  const value = scheduleData?.rows
  const [query, setQuery] = useState('')
  const [choosing, show] = useState(false)
  const [page, go] = useState(1)
  const missingDelivery = params.has('submission') && !params.get('delivery')
  const row = missingDelivery ? undefined : params.has('delivery') ? value?.find(d => d.id === params.get('delivery')) : value?.[0]
  const submission = params.get('submission')
  const selectedId = params.get('delivery')
  // Keep filters only while navigating within this class and delivery.
  const jobView = useMemo(() => new Map<string, JobView>(), [selectedId])
  const { state, key, pathname } = useLocation()
  const [filter, setFilter] = useState(initialFilter)
  useLayoutEffect(() => {
    if (!submission) return
    const base = '?class=' + room + '&delivery=' + selectedId
    const saved = history.get(key) ?? (state?.fromSubmissions === base ? filter : initialFilter)
    history.set(key, saved)
    setFilter({ ...saved, review: { id: submission, index: state?.rowIndex ?? saved.offset } })
  }, [submission, selectedId, room, state, key, history])
  // The overview supplies the initial queue. Returning from a review restores
  // the lecturer's live filter, including changes made after following the link.
  useLayoutEffect(() => {
    if (submission) return
    const queue = params.get('queue')
    const status = queue === 'review' ? 'PENDING_REVIEW' : queue === 'grade' ? 'SUBMITTED' : ''
    setFilter({ ...initialFilter, status })
  }, [selectedId])
  const [notice, setNotice] = useState<{ id: string; submission: string | null; message: string }>()
  useEffect(() => {
    if (row && !params.has('delivery')) navigate({ class: room, delivery: row.id }, { replace: true })
  }, [row, room, params, navigate])
  const receipt = notice && notice.id === params.get('delivery') && notice.submission === submission &&
    <p role="status">{ui(notice.message)}</p>
  const header = jobs && <JobsHeader row={error ? undefined : row} />
  if (error) return <>{header}{picker}{receipt}<p role="alert">{ui(error)} <button className="text-link" onClick={reload}>{ui('Retry')}</button></p></>
  if (!value) return <>{header}{receipt}<p role="status">{ui('Loading deliveries…')}</p></>
  const matches = filterDeliveries(value, query)
  const result = pageOf(matches, page, 8)
  const choose = (id: string) => {
    setNotice(undefined)
    setQuery('')
    show(false)
    go(1)
    navigate({ class: room, delivery: id })
  }
  const selectedOutsideFilter = row && !matches.includes(row)
  return <>
    {header}
    <Panel className={jobs ? 'gb-context job-context' : 'gb-context'} title={ui('Assignment delivery')} action={<button className="button button-secondary" onClick={() => {
      setNotice(undefined); reload()
    }}>{jobs ? ui('Refresh deliveries') : pathname.endsWith('/similarity-viva') ? ui('Refresh') : ui('Refresh gradebook')}</button>}>
      {jobs ? <div className="job-room"><span>{ui('Class')}</span>{picker}</div> : picker}
      {missingDelivery && <p role="alert" className="field-error">{ui('Incomplete review link. Select an assignment.')}</p>}
      {!missingDelivery && params.has('delivery') && !row && <p role="alert" className="field-error">{ui('Delivery no longer available. Select another assignment.')}</p>}
      {!value.length ? <p>{ui('No assignments have been delivered to this class.')}{' '}
        <Link className="text-link" to={'/lecturer/deliveries?class=' + room}>{ui('Assign to this class')}</Link></p>
        : value.length > 10 ? <>
          <button type="button" className="button button-secondary gb-picker" aria-haspopup="dialog"
            onClick={() => { setQuery(''); go(1); show(true) }}>
            {jobs && <small>{ui('Assignment delivery')}</small>}
            {row ? row.title + ' · ' + deliveryCode(row.id) : ui('Select an available delivery')} ▾
          </button>
          {choosing && <ClassModal title={ui('Assignment delivery')} close={() => show(false)}>
            <label className="field">{ui('Search assignments')}
              <input data-initial type="search" placeholder={ui('Title or delivery ID')} value={query}
                onChange={e => { setQuery(e.target.value); go(1) }} />
            </label>
            {!matches.length && <p role="status">{ui('No matching assignments.')}</p>}
            {result.items.map(d => <button key={d.id} type="button" className="gb-choice" onClick={() => choose(d.id)}>
              {d.title}<small>{formatDateTime(d.deadline_at)} · {deliveryCode(d.id)}</small>
            </button>)}
            {result.pages > 1 && <div className="gb-pages">
              <button className="text-link" disabled={result.page === 1} onClick={() => go(result.page - 1)}>{ui('Previous page')}</button>
              {result.page} / {result.pages}
              <button className="text-link" disabled={result.page === result.pages} onClick={() => go(result.page + 1)}>{ui('Next page')}</button>
            </div>}
          </ClassModal>}
        </> : <>
          <div className="v2-options">
            <label className="field">{ui('Assignment')}<select aria-label={ui('Assignment')} value={row?.id ?? ''}
              onChange={e => choose(e.target.value)}>
              {!row && <option disabled value="">{ui('Select an available delivery')}</option>}
              {selectedOutsideFilter && <option disabled value={row.id}>{ui('Current:')} {row.title} · {deliveryCode(row.id)}</option>}
              {matches.map(d => <option key={d.id} value={d.id}>{d.title} · {formatDateTime(d.deadline_at)} · {deliveryCode(d.id)}</option>)}
            </select></label>
          </div>
          {query && <div className="v2-actions">
            <span role="status">{matches.length ? matches.length + ' ' + ui('of') + ' ' + value.length + ' ' + ui('Assignments') : ui('No matching assignments.')}
              {selectedOutsideFilter && ' ' + ui('The current assignment is still displayed below.')}</span>
            <button type="button" className="text-link" onClick={() => setQuery('')}>{ui('Clear search')}</button>
          </div>}
        </>}
      {notice && notice.id === row?.id && notice.submission === submission && <p role="status">{ui(notice.message)}</p>}
    </Panel>
    {row && jobs && <V2Jobs key={row.id + row.status} api={api} row={row} views={jobView} />}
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
  const { formatDateTime } = useTimeZone()
  const { ui, language } = useLanguage()
  const [params] = useSearchParams()
  const { state, pathname, hash } = useLocation()
  const evidence = pathname.endsWith('/similarity-viva')
  const vi = language === 'vi'
  const [oral, setOral] = useState(() => params.get('queue') === 'viva' || hash === '#viva')
  const [oralFilter, setOralFilter] = useState(initialFilter)
  const navigate = useNavigate()
  const { data, error, reload, activity, blocked, canWrite, paused, polling } = useGradebook(api, row)
  const backLink = useRef<HTMLAnchorElement>(null)
  const reviewing = params.get('submission')
  const detail = state?.detail && reviewing
  const viva = hash === '#viva'
  const selected = reviewing ? data?.rows.find(item => item.submission_id === reviewing) : undefined
  const [decision, setDecision] = useState<{ id: string; receipt?: ReviewReceipt }>()
  const message = decision?.receipt && reviewMessage(decision.receipt, selected)
  // A resumed GET can remount the review before the POST returns. Only the
  // original pending action on this board may attach its acknowledgement.
  function beginDecision(id: string) {
    const pending = { id }
    setDecision(pending)
    return (receipt?: ReviewReceipt) => setDecision(current => {
      if (current !== pending) return current
      return receipt ? { id, receipt } : undefined
    })
  }
  useEffect(() => {
    if (decision && (reviewing !== decision.id || error || (decision.receipt && data && !blocked && !message)))
      setDecision(undefined)
  }, [decision, reviewing, error, data, blocked, message])

  // A failed acknowledgement must survive opening another review and coming back.
  // A deliberate schedule refresh remounts the board with a fresh server snapshot.
  const [failures, setFailures] = useState<Record<string, string>>({})
  const target = reviewing ?? 'grade-now'
  const [confirming, setConfirming] = useState<string>()
  useEffect(() => setConfirming(undefined), [reviewing])
  const guard = {
    blocked, canWrite,
    warning: failures[target],
    fail: (message: string) => setFailures(previous => ({ ...previous, [target]: message })),
  }
  const ready = !!data
  useLayoutEffect(() => {
    if (reviewing && ready && (state?.fromSubmissions || detail)) {
      backLink.current?.focus({ preventScroll: true })
      backLink.current?.scrollIntoView({ block: 'start' })
    }
  }, [reviewing, ready, state, detail])
  if (!data && activity === 'offline') return <p role="status">{ui('Offline. The gradebook will refresh when you reconnect.')}</p>
  if (error || (!data && paused)) return <FeedbackState kind="error" title={ui('Gradebook unavailable')} message={ui(error) || ui(blocked)}
    action={{ label: ui('Try again'), onClick: reload }} />
  if (!data) return <FeedbackState kind="loading" title={ui('Loading submissions')} message={ui('Checking the latest grading status…')} />
  const { rows, progress } = data
  const base = '?class=' + row.class_id + '&delivery=' + row.id
  if (params.has('submission')) {
    // The API decoder returns a stable projection of the selected submission.
    const decisionKey = selected && JSON.stringify(selected)
    return <>
      <Link ref={backLink} className="text-link review-back" replace to={base} onClick={event => {
        if ((!detail && state?.fromSubmissions !== base) || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        navigate(-1)
      }}>{detail ? state?.parent === '/lecturer/gradebook' ? (vi ? 'Về duyệt bài' : 'Back to review') : (vi ? 'Quay lại' : 'Back') : ui('Back to submissions')}</Link>
      {message && (!blocked || polling) && <p role="status">{ui(message)}</p>}
      {confirming && confirming !== decisionKey && <p role="alert">
        {ui('This submission changed. Review the latest evidence before confirming again.')}
      </p>}
      {selected ? <V2Review key={decisionKey} evidenceView={evidence} oralView={viva}
        api={api} delivery={row.id} row={selected} rows={rows} beginDecision={beginDecision}
        guard={{ ...guard, confirming: open => setConfirming(open ? decisionKey : undefined) }} />
        : <p role="alert">{ui('Submission not found in this delivery.')}</p>}
    </>
  }
  if (evidence) {
    // Match the dashboard and Gradebook status filter. A held high-risk
    // submission still needs the publication guard, but isn't in this queue.
    const queue = rows.filter(r => r.status === 'MEET_LECTURER')
    return <>
      <div className="gb-tabs">
        <button type="button" data-view="pairs" aria-pressed={!oral} onClick={() => setOral(false)}>
          {vi ? 'Phân tích tương đồng' : 'Similarity analysis'} <span>{rows.length}</span>
        </button>
        <button type="button" data-view="viva" aria-pressed={oral} onClick={() => setOral(true)}>
          {vi ? 'Vấn đáp' : 'Viva'} <span>{queue.length}</span>
        </button>
      </div>
      {oral && !queue.length ? <p role="status">{vi ? 'Chưa có bài cần vấn đáp.' : 'No submissions awaiting Viva.'}</p> :
        <SubmissionList key={String(oral)} evidence oral={oral} rows={oral ? queue : rows} base={base}
          filter={oral ? oralFilter : filter} setFilter={oral ? setOralFilter : setFilter} />}
    </>
  }
  return <>
    {progress ? <Panel className="gb-progress" title={ui('Publication progress')} action={<Link className="text-link" to={'/lecturer/jobs' + base}>{ui('View jobs')}</Link>} description={ui('Closed') + ' ' + formatDateTime(progress.batch.closed_at)}>
      <progress aria-label={ui('Published score')} max={Math.max(1, progress.batch.accepted_count)} value={progress.published} />
      <p role="status"><strong>{ui(progress.status.replaceAll('_', ' '))}</strong> · {progress.batch.accepted_count} {ui('accepted ·')} {progress.published} {ui('published ·')} {progress.blocked} {ui('blocked')}</p>
      {paused && <p role="status">{ui('Automatic updates paused. Refresh the gradebook to check progress.')}</p>}
      {rows.some(r => r.status === 'WAITING_DEADLINE') &&
        <p>{ui('Scores waiting for the deadline are not visible to students. Refresh after the deadline.')}</p>}
    </Panel> : <Controls api={api} row={row} refresh={refresh} rows={rows} guard={guard} />}
    <SubmissionList rows={rows} base={base} filter={filter} setFilter={setFilter} />
  </>
}

// Reordering the same submissions does not invalidate an open confirmation.
function sameSubmissions(previous: GradebookRow[], current: GradebookRow[]) {
  if (previous.length !== current.length) return false
  const byId = new Map(previous.map(row => [row.submission_id, row]))
  return current.every(row => {
    const before = byId.get(row.submission_id)
    return before?.student_id === row.student_id && before.revision === row.revision
  })
}

function Controls({ api, row, refresh, rows, title, action: sharedAction, guard }: BoardProps & {
  guard?: GradebookGuard
  rows?: GradebookRow[]; title?: string; action?: ReturnType<typeof useAction>
}) {
  const { formatDateTime, zone } = useTimeZone()
  const { ui } = useLanguage()
  const [editingSchedule, editSchedule] = useState(false)
  const ownAction = useAction()
  const action = sharedAction ?? ownAction
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  // Keep a partially edited wall time tied to the zone shown when typing started.
  const [edit, setEdit] = useState<{ value: string; zone: string }>()
  const inputZone = edit?.zone ?? zone
  const original = localDeadline(row.deadline_at, inputZone)
  const deadline = edit?.value ?? original
  const [mode, setMode] = useState<Schedule['mode']>(row.mode)
  const count = rows?.length
  const [request, setRequest] = useState<{ preview?: GradePreview; rows?: GradebookRow[] }>()
  const [previewError, setPreviewError] = useState('')
  const preview = request?.preview
  const [writing, setWriting] = useState(false)
  const locked = writing || !!guard?.warning
  const changed = deadline !== original || mode !== row.mode

  // Gradebook rows do not carry the delivery revision. Recheck just the open
  // preview after a resume, even if the number of submissions stayed the same.
  const checking = !!request && request.rows !== rows
  const blocked = guard?.blocked || (checking ? 'Checking the grading preview…' : '')
  useEffect(() => {
    if (!request || !rows || locked) return
    if (changed) {
      setRequest(undefined)
      return
    }
    if (guard?.blocked) {
      if (!preview) setRequest(undefined)
      return
    }
    if (request.rows === rows) return
    const controller = new AbortController()
    const { signal } = controller
    function rejectPreview(message: string) {
      setRequest(undefined)
      setPreviewError(message)
    }
    const mismatch = 'Submission list, count or delivery changed. Refresh the gradebook for a new preview.'
    if (request.rows && !sameSubmissions(request.rows, rows)) {
      rejectPreview(mismatch)
      return
    }
    void api.previewGrade(row.id, signal).then(next => {
      if (signal.aborted) return
      try { confirmBody(row, next, rows.length) }
      catch { return rejectPreview(mismatch) }
      if (preview && (next.eligible !== preview.eligible || next.title !== preview.title ||
          next.class_name !== preview.class_name)) return rejectPreview(mismatch)
      setRequest({ preview: next, rows })
    }).catch(cause => {
      if (!signal.aborted) rejectPreview(readError(cause))
    })
    return () => controller.abort()
  }, [api, row, rows, request, preview, changed, locked, guard?.blocked])

  async function mutate(write: () => Promise<void>, success: string, scheduleChange = false) {
    setWriting(true)
    try {
      await write()
      if (mounted.current) refresh(success)
    } catch (cause) {
      if (scheduleChange) {
        const rechecking = cause instanceof ApiError && cause.code === 'INVALID_RESPONSE'
        if (mounted.current) refresh(cause instanceof ApiError && cause.status === 409
          ? 'The schedule changed. Review the latest schedule before editing again.'
          : 'Update not confirmed. Review the latest schedule before trying again.', !rechecking)
        return
      }
      setRequest(undefined)
      guard?.fail(cause instanceof ApiError && cause.status === 409
        ? 'The delivery has changed. Refresh before trying again.'
        : 'Update not confirmed. Refresh to check the server before trying again.')
    }
  }

  const expanded = editingSchedule || count === undefined || changed
  return <Panel className={count === undefined ? '' : 'gb-schedule'} title={title ?? ui('Grading schedule')} description={ui(row.status) + ' · ' + ui(row.mode) + ' ' + ui('· Due') + ' ' + formatDateTime(row.deadline_at)}>
    <fieldset className="v2-author" disabled={((action.busy || checking) && !preview) || locked}>
      {canEdit(row) && !preview && <div className="v2-options" hidden={!expanded}>
        <label className="field">{ui('Deadline')} ({inputZone})<input type="datetime-local" step="1" value={deadline}
          onChange={e => { action.clear(); setEdit(e.target.value === original ? undefined : { value: e.target.value, zone: inputZone }) }} /></label>
        <label className="field">{ui('Grading mode')}<select aria-label={ui('Grading mode')} value={mode}
          onChange={e => { action.clear(); setMode(e.target.value as Schedule['mode']) }}>
          <option value="AUTO">{ui('Automatic at deadline')}</option><option value="MANUAL">{ui('Manual')}</option>
        </select></label>
      </div>}
      {preview && !guard?.warning && count !== undefined ? <ClassModal title={ui('Start grading?')} busy={writing} close={() => setRequest(undefined)}>
        <div className="grade-confirm">
          <strong>{preview.title} · {preview.class_name}</strong>
          <p>{preview.received} {ui('of')} {preview.eligible} {ui('students submitted. Confirming closes submissions immediately for the entire class. This cannot be undone.')}</p>
          {blocked && !writing && <p role="status">{ui(blocked)}</p>}
          <div className="class-dialog-actions">
            <button type="button" data-initial className="button button-secondary" disabled={locked} onClick={() => setRequest(undefined)}>{ui('Cancel')}</button>
            <button type="button" className="button button-primary" disabled={locked || changed || !!blocked} onClick={() => action.run(async () => {
              if (changed || blocked || !guard?.canWrite()) return
              const body = confirmBody(row, preview, count)
              await mutate(async () => {
                await api.gradeNow(row.id, body, crypto.randomUUID(), row.class_id, preview.received)
              }, 'Grading batch accepted.')
            })}>{ui('Confirm and close submissions')}</button>
          </div>
        </div>
      </ClassModal> : <div className="v2-actions">
        {canEdit(row) && count !== undefined && !changed && <button type="button" className="button button-secondary"
          aria-expanded={editingSchedule} onClick={() => editSchedule(!editingSchedule)}>
          {editingSchedule ? ui('Cancel') : ui('Edit schedule')}
        </button>}
        {canEdit(row) && expanded && <button className={'button ' + (count === undefined ? 'button-primary' : 'button-secondary')} disabled={!changed} onClick={() => action.run(async () => {
          if (!canEdit(row)) throw new InputError('This schedule has closed. Refresh to see the latest status.')
          const { deadline_at } = schedule(row.opens_at, deadline === original ? row.deadline_at : deadline, Date.now(), inputZone)
          await mutate(async () => {
            await api.changeSchedule(row.id, { revision: row.revision, deadline_at, mode }, row)
          }, 'Schedule updated.', true)
        })}>{ui('Save schedule')}</button>}
        {count !== undefined && <button className="button button-primary" disabled={!!blocked || !canGrade(row, count) || changed}
          onClick={() => {
            if (changed || blocked || !guard?.canWrite()) return
            action.clear()
            setPreviewError('')
            setRequest({})
          }}>{ui('Grade Now')}</button>}
        {count === undefined && <button type="button" className="button button-secondary" onClick={() => refresh('')}>{ui('Cancel')}</button>}
        {count !== undefined && changed && <span>{ui('Save the schedule or refresh before grading.')}</span>}
      </div>}
    </fieldset>
    {!preview && blocked && <p role="status">{ui(blocked)}</p>}
    {previewError && <p role="alert" className="field-error">{ui(previewError)}</p>}
    {action.busy && <p role="status">{ui('Checking delivery…')}</p>}
    {(guard?.warning || action.error) && <p role="alert" className="field-error">{ui(guard?.warning || action.error)}</p>}
  </Panel>
}
