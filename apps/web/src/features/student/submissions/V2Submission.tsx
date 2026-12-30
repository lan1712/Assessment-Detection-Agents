import { useTimeZone } from '../../../i18n/TimeZoneProvider.tsx'
import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { waitForActivePage } from '../../../shared/usePageActivity.ts'
import { useLeaveWarning } from '../../../shared/hooks/useLeaveWarning.ts'
import { Link, useLocation } from 'react-router'
import { statement as sumStatement } from '../../../../../../contracts/staging-samples.mjs'
import type { V2Client } from '../../../app/workspace.ts'
import { ApiError, readError, readbackError } from '../../../shared/api/errors.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { languages as supportedLanguages, type Language, type LanguageConfig, type Receipt } from '../../../shared/api/v2/types.ts'
import { ClassModal } from '../../classes/ClassModal.tsx'
import { deliveryCode } from '../../../shared/delivery.ts'
import { studentList, StudentListBack, type StudentList } from '../StudentListBack.tsx'
import { accessLost, loadSubmission, verifySubmission } from './loadSubmission.ts'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { ProblemViewer } from '../../../shared/components/problem-editor/ProblemViewer.tsx'
import { Examples } from '../../../mocks/AssignmentGrading.tsx'
import './solutionWorkspace.css'
import { assemble, sections } from '../../../mocks/editorModel.ts'
import { labels } from '../../../mocks/languages.ts'
import '../../../mocks/languages.css'
import { type EditsByLanguage, canSubmit, clearDeliveryDrafts, compatibleSamples, draftForCopy, extension, percentage, readSolution, solutionDrafts, sourceEdits } from './solution.ts'

const SolutionEditor = lazy(() => import('./SolutionEditor.tsx'))

const runErrors = new Map([
  ['PUBLIC_TESTS_UNAVAILABLE', 'Public tests are unavailable. Ask your instructor to check the assignment.'],
  ['LIMIT_REACHED', 'Run limit reached. Wait a minute before running again.'],
  ['IDE_QUEUE_FULL', 'The run queue is full. Try again shortly.'],
  ['IDE_RUN_ACTIVE', 'You already have a run waiting or running.'],
  ['WINDOW_CLOSED', 'The assignment closed before this run could start.'],
  ['EXECUTION_DISABLED', 'Native Judge is locked. Ask your instructor to open a test session.'],
  ['JUDGE_UNAVAILABLE', 'Native Judge is unavailable. Try again later.'],
  ['RUN_OUTCOME_UNKNOWN', 'Could not confirm the run result. The code was not sent again.'],
  ['COMPILE_ERROR', 'Compilation failed. Check your code.'],
  ['RUNTIME_ERROR', 'The program stopped with a runtime error.'],
  ['TIME_LIMIT', 'The program exceeded the time limit.'],
  ['RESOURCE_LIMIT', 'The program exceeded the sandbox resource limit.'],
])

type Props = { api: V2Client; id: string }
type Snapshot = {
  revision: string
  classId: string
  language: Language
  edits: EditsByLanguage
  unsaved: Record<string, boolean>
  copy?: EditsByLanguage
}
type Loaded = Awaited<ReturnType<typeof loadSubmission>>

// Display the current wait. The client enforces the deadline across screens.
function useSubmissionWait() {
  const [seconds, setSeconds] = useState(0)
  const [method, setMethod] = useState<'GET' | 'POST'>('GET')
  const until = useRef(0)
  const check = useCallback(() => {
    setSeconds(Math.max(0, Math.ceil((until.current - Date.now()) / 1000)))
  }, [])
  const wait = useCallback((delay: number, request: 'GET' | 'POST') => {
    setMethod(request)
    until.current = Date.now() + delay
    check()
  }, [check])
  const limit = useCallback((cause: unknown, request: 'GET' | 'POST') => {
    if (!(cause instanceof ApiError) || cause.status !== 429 || !cause.retryAfterMs) return false
    wait(cause.retryAfterMs, request)
    return true
  }, [wait])
  const waiting = seconds > 0
  useEffect(() => {
    if (!waiting) return
    const timer = window.setInterval(check, 1000)
    return () => window.clearInterval(timer)
  }, [check, waiting])
  const unit = seconds === 1 ? 'second' : 'seconds'
  const message = waiting ? 'Too many requests. Try again in ' + seconds + ' ' + unit + '.' : ''
  // Submitting requires a preflight GET and a POST. Checking status only reads.
  return { limit, wait, message, readMessage: method === 'GET' ? message : '' }
}

export default function V2Submission({ api, id, userId }: Props & { userId: string }) {
  const { formatDateTime } = useTimeZone()
  const { ui } = useLanguage()
  const origin = studentList(useLocation().state)
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const submissionWait = useSubmissionWait()
  const { limit, wait, message } = submissionWait
  const [attempt, retry] = useState<{ revision?: string }>({})
  const [data, setData] = useState<Loaded & { notSent?: boolean; receiptDraft?: Snapshot }>()
  const [error, setError] = useState('')
  const restrict = useCallback((cause: ApiError, revision?: string, beforeUpload = false) => {
    // Tab storage contains assembled code, including locked starter lines.
    if (revision) solutionDrafts(userId, { id, revision_id: revision }).clear()
    else clearDeliveryDrafts(userId, id)
    setSnapshot(current => {
      if (!current || cause.status === 401) return undefined
      return { ...current, unsaved: Object.fromEntries(Object.keys(current.edits).map(lang => [lang, true])) }
    })
    setData(undefined)
    setError((beforeUpload ? 'Your solution was not sent. ' : '') + readbackError(cause, 'receipt'))
  }, [id, userId])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setData(undefined)
    wait(0, 'GET')
    setError('')
    void loadSubmission(api, id, signal).then(result => {
      if (signal.aborted) return
      if (result.submitted) {
        // Preserve only this revision's local edits for copying, including any that failed to save.
        const store = solutionDrafts(userId, result.row)
        const saved = store.restore(result.problem.languages)
        store.clear()
        setData({ ...result, receiptDraft: {
          edits: saved.edits, language: result.problem.languages[saved.index].language,
          revision: result.row.revision_id, classId: result.row.class_id, unsaved: {},
        } })
      } else {
        if (result.submitted === false) wait(api.submitRetryAfter?.(id) ?? 0, 'POST')
        setData(result)
      }
    }).catch(cause => {
      if (signal.aborted) return
      if (cause instanceof ApiError && accessLost(cause)) return restrict(cause, attempt.revision)
      setError(limit(cause, 'GET') ? 'Refresh to try again.' : readbackError(cause, 'receipt'))
    })
    return () => controller.abort()
  }, [api, id, userId, attempt, limit, wait, restrict])
  const matches = data && snapshot?.revision === data.row.revision_id && snapshot.classId === data.row.class_id
  const current = matches ? snapshot : data?.receiptDraft
  const copy = snapshot?.copy && Object.keys(snapshot.copy).length ? snapshot.copy : undefined
  const changed = data && !matches && copy
  return <>
    <StudentListBack origin={origin} />
    {error ? <>
        <FeedbackState kind="error" title={ui('Assignment unavailable')} message={ui(message || error)}
          action={message ? undefined : { label: ui('Refresh'), onClick: () => retry({ revision: snapshot?.revision }) }} />
        <Link className="text-link" to="/student/results">{ui('My results')}</Link>
      </>
      : !data ? <FeedbackState kind="loading" title={ui('Opening assignment')} message={ui('Checking submission status…')} />
      : changed ? <FeedbackState kind="empty" title={ui('Assignment changed')}
          message={ui('Copy your previous edits now. Opening the updated assignment will discard this copy.')}
          action={{ label: ui('Open updated assignment'), onClick: () => setSnapshot(undefined) }} />
      : <>
        <PageHeader title={data.problem.title} description={ui('Due') + ' ' + formatDateTime(data.row.deadline_at)} />
        <div className="solution-workspace">
          <Panel title={ui('Problem statement')} className="submit-panel">
            <ProblemViewer value={data.problem.statement} format={data.problem.format} />
            {!!data.problem.public_tests.length && <><h3>{ui('Public test cases')}</h3><Examples tests={data.problem.public_tests} /></>}
          </Panel>
          <Panel title={ui('Your solution')} className="submit-panel">
            {data.receipt ? <>
              <SubmissionReceipt receipt={data.receipt} id={id} notSent={data.notSent} origin={origin} />
              {current && Object.keys(current.edits).length > 0 &&
                <DraftCopy draft={current} languages={data.problem.languages} />}
            </>
              : <Editor userId={userId} api={api} data={data} submissionWait={submissionWait}
                  snapshot={current}
                  refresh={draft => { setSnapshot(draft); retry({ revision: draft.revision }) }}
                  denied={(cause, draft, beforeUpload) => {
                    setSnapshot(draft)
                    restrict(cause, draft.revision, beforeUpload)
                  }}
                  finish={(receipt, unsent) => {
                    setSnapshot(unsent)
                    setData({ row: data.row, problem: data.problem, receipt, submitted: true, notSent: !!unsent })
                  }} />}
          </Panel>
        </div>
      </>}
    {(!data || changed) && snapshot && copy && <DraftCopy draft={{ ...snapshot, edits: copy }} />}
  </>
}

function SubmissionReceipt({ receipt, id, notSent, origin }: {
  receipt: Receipt; id: string; notSent?: boolean; origin?: StudentList
}) {
  const { formatDateTime } = useTimeZone()
  const { ui } = useLanguage()
  return <div role="status" className="mock-example">
    <h3>{notSent ? ui('Already submitted') : ui('Submission received')}</h3>
    {notSent && <p>{ui('Your current solution was not sent. This receipt is for the earlier submission.')}</p>}
    <p>{receipt.submission_id}</p>
    <p>{labels[receipt.language]} - <time dateTime={receipt.accepted_at}>{formatDateTime(receipt.accepted_at)}</time></p>
    <Link className="text-link" state={origin} to={'/student/assignments/' + id + '/result'}>{ui('View result')}</Link>
  </div>
}

function DraftCopy({ draft, languages }: { draft: Snapshot; languages?: LanguageConfig[] }) {
  const { ui } = useLanguage()
  const available = (languages?.map(item => item.language) ?? supportedLanguages).filter(lang => draft.edits[lang])
  const [selected, select] = useState<string>(draft.language)
  const language = available.find(lang => lang === selected) ?? available[0]
  const config = languages?.find(item => item.language === language)
  const area = useRef<HTMLTextAreaElement>(null)
  const [feedback, setFeedback] = useState('')
  const leaveDialog = useLeaveWarning('Leave and lose your local draft? Copy your code first.',
    'Log out and lose your local draft? Copy your code first.')
  if (!language) return leaveDialog
  // While rechecking access, omit the problem and locked starter lines.
  const edits = draft.edits[language]
  const code = config ? assemble(sections(config), edits) : Object.values(edits).join('\n')

  async function copy() {
    const field = area.current
    if (!field) return
    try {
      await navigator.clipboard.writeText(field.value)
      if (area.current === field) setFeedback('Code copied.')
    } catch {
      if (area.current !== field) return
      field.focus()
      field.select()
      setFeedback('Code selected. Copy it manually.')
    }
  }

  return <div className="solution-tools solution-recovery">
    {leaveDialog}
    <p>{config ? ui('Your local draft may differ from the submitted code.') : ui('Only the editable parts you changed are shown. Without starter code, this copy may be incomplete.')}
      {' '}{ui('Copy your code before leaving or reloading this page.')}</p>
    <div className="solution-actions">
      {available.length > 1 && <label className="field">{ui('Draft language')}
        <select value={language} onChange={event => {
          select(event.target.value)
          setFeedback('')
        }}>
          {available.map(lang => <option key={lang} value={lang}>{labels[lang]}</option>)}
        </select>
      </label>}
      <button type="button" className="button button-secondary" onClick={copy}>{ui('Copy code')}</button>
      <span role="status">{ui(feedback)}</span>
    </div>
    <label className="field">{ui('Local draft (')}{labels[language]})
      <textarea key={language} ref={area} readOnly rows={10} wrap="off" spellCheck={false} value={code} />
    </label>
  </div>
}

function Editor({ userId, api, data: { row, problem, submitted, warning }, refresh, denied, snapshot, finish, submissionWait }: {
  denied: (cause: ApiError, draft: Snapshot, beforeUpload: boolean) => void
  submissionWait: ReturnType<typeof useSubmissionWait>
  finish: (receipt: Receipt, unsent?: Snapshot) => void
  userId: string; api: V2Client; data: Loaded; snapshot?: Snapshot; refresh: (current: Snapshot) => void
}) {
  const { ui } = useLanguage()
  const { limit, message: waitMessage, readMessage } = submissionWait
  const [store] = useState(() => solutionDrafts(userId, row))
  const [initial] = useState(() => snapshot
    ? { edits: snapshot.edits, index: Math.max(0, problem.languages.findIndex(lang => lang.language === snapshot.language)) }
    : store.restore(problem.languages))
  const [index, select] = useState(initial.index)
  const [restored, setRestored] = useState(() => new Set(Object.keys(initial.edits)))
  const [unsaved, setUnsaved] = useState<Record<string, boolean>>(snapshot?.unsaved ?? {})
  // Only a successful read of the same delivery, class and revision can
  // restore drafts removed from tab storage after an access failure.
  useEffect(() => {
    if (!snapshot || submitted !== false || !Object.values(snapshot.unsaved).some(Boolean)) return
    const failures = { ...snapshot.unsaved }
    for (const lang of problem.languages) {
      const edits = snapshot.edits[lang.language]
      if (edits && failures[lang.language]) failures[lang.language] = !store.save(lang, edits)
    }
    store.select(problem.languages[initial.index].language)
    setUnsaved(failures)
  }, [snapshot, submitted, problem.languages, store, initial.index])
  const config = problem.languages[index]
  const { language } = config
  const supportsRun = problem.statement === sumStatement || problem.statement === 'Add two numbers.'
  const options = supportsRun ? compatibleSamples(config) : []
  const sampleHint = problem.ide_queue ? '' : !supportsRun
    ? 'Staging supports running and submitting the synthetic sum assignment only.'
    : options.length === 0
      ? 'No supported sample fits this starter code. Ask your lecturer for a revision with a compatible template or an empty starter.'
      : ''
  const [drafts, setDrafts] = useState(initial.edits)
  const edits = drafts[language] ?? {}
  const [input, setInput] = useState('2 3')
  const [output, setOutput] = useState<string>()
  const [tests, setTests] = useState('')
  const workspace = useRef<HTMLDivElement>(null)
  const [expanded, expand] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [confirm, setConfirm] = useState<'submit' | 'reset'>()
  const [invalidUpload, setInvalidUpload] = useState(false)
  const [uncertain, setUncertain] = useState(submitted === undefined)
  const [open, setOpen] = useState(() => canSubmit(row, Date.now()))
  const dirty = Object.keys(drafts).length > 0
  const failed = Object.values(unsaved).some(Boolean)
  const leaveMessage = submitting ? 'Please wait for the submission check to finish.'
    : !dirty ? '' : failed ? 'A draft could not be saved. Leave and lose unsaved changes?'
    : uncertain ? 'Submission status is unknown. Your code is saved in this tab.'
    : 'Your code is saved in this tab but has not been submitted.'
  const leaveDialog = useLeaveWarning(leaveMessage, 'Logging out deletes your code drafts in this tab.', submitting)
  const mounted = useRef(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => {
    mounted.current = true
    const onScreen = () => expand(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onScreen)
    const timer = window.setInterval(() => setOpen(current => current && canSubmit(row, Date.now())), 1000)
    return () => { mounted.current = false; document.removeEventListener('fullscreenchange', onScreen); window.clearInterval(timer); active.current?.abort() }
  }, [row])

  function clear() {
    setError('')
    setOutput(undefined)
    setTests('')
    setInvalidUpload(false)
  }
  function update(next: Record<number, string>) {
    clear()
    if (!mounted.current) return
    const blocks = sections(config)
    const changed = assemble(blocks, next) !== assemble(blocks, {})
    const saved = store.save(config, next)
    const updated = { ...drafts }
    if (changed) updated[language] = next
    else delete updated[language]
    setDrafts(updated)
    setRestored(previous => { const copy = new Set(previous); copy.delete(language); return copy })
    setUnsaved(previous => ({ ...previous, [language]: !saved }))
  }
  async function upload(file: File) {
    clear()
    setBusy('Reading file…')
    try { update(await readSolution(config, file)) }
    catch (cause) {
      setInvalidUpload(true)
      setError(cause instanceof Error ? cause.message : 'File not loaded.')
    } finally { setBusy('') }
  }

  function capture(): Snapshot {
    return { revision: row.revision_id, classId: row.class_id, language, edits: drafts, unsaved,
      copy: draftForCopy(problem.languages, drafts) }
  }

  async function perform(action: 'RUN_CODE' | 'RUN_TEST' | 'SUBMIT') {
    if (active.current || busy || uncertain || invalidUpload || (action === 'SUBMIT' && waitMessage)) return
    setError('')
    if (action === 'RUN_CODE') setOutput(undefined)
    if (action === 'RUN_TEST') setTests('')
    let source_code: string
    try {
      source_code = assemble(sections(config), edits)
      sourceEdits(config, source_code)
    } catch (cause) {
      return setError(cause instanceof Error ? cause.message : 'Check your source.')
    }
    if (action === 'RUN_CODE' && !problem.ide_queue && (!/^-?\d{1,4}[ \t]+-?\d{1,4}$/.test(input.trim()) ||
        input.trim().split(/\s+/).some(n => Math.abs(Number(n)) > 1000)))
      return setError('Enter two integers between -1000 and 1000.')
    if (action === 'RUN_CODE' && problem.ide_queue && new TextEncoder().encode(input).length > 65536)
      return setError('Standard input must be at most 64 KiB.')
    const submit = action === 'SUBMIT'
    let uploadStarted = false
    let readingRun = false
    if (!canSubmit(row, Date.now())) return setOpen(false)
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    setSubmitting(submit)
    const running = action === 'RUN_CODE' ? 'Running on Native Judge…' : 'Running public tests on Native Judge…'
    setBusy(submit ? 'Checking submission status…' : problem.ide_queue ? 'Sending run…' : running)
    try {
      const key = crypto.randomUUID()
      if (submit) {
        const existing = await verifySubmission(api, row, signal)
        if (signal.aborted) return
        if (existing) {
          store.clear()
          finish(existing, capture())
          return
        }
        if (document.hidden || !navigator.onLine) {
          setError('Your solution was not sent. Check your connection and try again.')
          return
        }
        setBusy('Submitting…')
        const file = new File([source_code], 'solution' + extension(config), { type: 'text/plain' })
        uploadStarted = true
        const accepted = await api.submit(row.id, { language, file }, key)
        if (signal.aborted) return
        store.clear()
        finish(accepted)
        return
      }
      const { run_id } = await api.tryCode(row.id, action === 'RUN_CODE'
        ? { language, source_code, mode: action, input } : { language, source_code, mode: action }, key)
      readingRun = true
      const stopPollingAt = Date.now() + (problem.ide_queue ? 900_000 : 60_000)
      for (let polls = 0; (problem.ide_queue ? Date.now() < stopPollingAt : polls < 75) && !signal.aborted; polls++) {
        await waitForActivePage(signal)
        const result = await api.runStatus(row.id, run_id, signal)
        if (result.status === 'FAILED') return setError(runErrors.get(result.error_code ?? '') ?? 'Run failed.')
        if (result.status === 'DONE') {
          if (action === 'RUN_CODE' && result.output !== undefined) return setOutput(result.output)
          if (action === 'RUN_TEST' && result.passed !== undefined)
            return setTests('Passed ' + result.passed + '/' + result.total + ' (' + percentage(result.passed, result.total) + ')')
          return setError('Unexpected run result.')
        }
        setBusy(result.status === 'QUEUED' ? 'Waiting in the run queue…' : running)
        await new Promise(resolve => setTimeout(resolve, result.status === 'QUEUED' ? 1500 : 800))
      }
      if (!signal.aborted) setError('Still waiting for the run result. No result was confirmed.')
    } catch (cause) {
      if (signal.aborted) return
      if (cause instanceof ApiError && accessLost(cause, readingRun))
        return denied(cause, capture(), submit && !uploadStarted)
      if (submit && cause instanceof ApiError && cause.status === 429) {
        if (!limit(cause, uploadStarted ? 'POST' : 'GET')) setError(readError(cause))
      } else if (cause instanceof ApiError && cause.code === 'SYNTHETIC_SAMPLE_REQUIRED')
        setError(sampleHint || 'Only supported synthetic samples are accepted. Load a compatible sample.')
      else if (cause instanceof ApiError && cause.code === 'WINDOW_CLOSED') setOpen(false)
      else if (submit && !uploadStarted) setError('Your solution was not sent. ' + readError(cause))
      else if (submit && cause instanceof ApiError && cause.code === 'SESSION_RENEWED')
        setError('Session renewed. Your solution was not sent. Please submit again.')
      else if (submit && (!(cause instanceof ApiError) || ![400, 422].includes(cause.status))) setUncertain(true)
      else if (!submit && cause instanceof ApiError)
        setError(cause.status === 429 && cause.retryAfterMs ? readError(cause)
          : runErrors.get(cause.code ?? '') ?? readError(cause))
      else setError('Request failed. Check your input and try again.')
    } finally {
      active.current = null
      setSubmitting(false)
      setBusy('')
    }
  }

  const languageSelector = (
    <label className="field">{ui('Language')} <select aria-label={ui('Language')} value={index} onChange={event => {
      clear()
      const next = Number(event.target.value)
      store.select(problem.languages[next].language)
      select(next)
    }}>
      {problem.languages.map((item, i) => <option key={item.language} value={i}>{labels[item.language]}</option>)}
    </select></label>
  )
  try { sections(config) } catch {
    return <>{leaveDialog}{languageSelector}<p role="alert">{ui('Invalid editable lines. Ask your lecturer to check the template.')}</p></>
  }
  if (uncertain || (!open && !busy)) return <div className="solution-tools">
    {leaveDialog}
    {warning && <p role="alert">{ui(warning)}</p>}
    <p role="status">{uncertain ? ui('Submission not confirmed. Check the server before trying again.') : ui('Submissions closed.')}</p>
    <div className="solution-actions">
      {languageSelector}
      <button className="button button-secondary" disabled={!!readMessage} onClick={() => refresh(capture())}>{ui('Check status')}</button>
    </div>
    {readMessage && <p role="status">{ui(readMessage)}</p>}
    <label className="field">{ui('Read-only solution')}
      <textarea readOnly rows={14} wrap="off" spellCheck={false} value={assemble(sections(config), edits)} />
    </label>
    {failed && <p role="alert">{ui('A draft could not be saved in this tab. Copy your code before leaving.')}</p>}
  </div>
  return <div className="solution-tools" ref={workspace}>
    {leaveDialog}
    <div className="solution-actions">
      <span className="solution-mode">{ui(problem.ide_queue
        ? 'Run your current code with your own input or the public tests.'
        : 'Run code and public tests use Native Judge during an open session. Only sum samples are accepted. Submission checks use Native Judge for designated sessions. Scores are simulated.')}</span>
      <button className="button button-secondary" onClick={async () => {
        try {
          if (document.fullscreenElement) await document.exitFullscreen()
          else await workspace.current!.requestFullscreen()
        } catch { setError('Full screen is unavailable in this browser.') }
      }}>{expanded ? ui('Exit full screen') : ui('Full screen')}</button>
    </div>
    <fieldset className="mock-fields" disabled={!!busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <div className="solution-actions">
        {languageSelector}
        <button className="button button-secondary" onClick={() => setConfirm('reset')}>{ui('Reset code')}</button>
        {options.map(({ index, edits }) => (
          <button key={index} className="button button-secondary" onClick={() => update(edits)}>
            {ui('Load sample')} {String.fromCharCode(65 + index)}
          </button>
        ))}
        {sampleHint && <p role="status">{ui(sampleHint)}</p>}
        <label className="button button-secondary solution-import">{ui('Load file')}
          <input type="file" aria-label={ui('Load file into editor (UTF-8, up to 256 KiB)')} accept={extension(config)} onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void upload(file)
          }} />
        </label>
      </div>
      {invalidUpload && <button className="button button-secondary" onClick={clear}>{ui('Keep previous code')}</button>}
      {failed && <p role="alert" className="field-error">{ui('A draft could not be saved in this tab. Copy your code before leaving.')}</p>}
      {!submitting && drafts[language] && !unsaved[language] && <p role="status" className="solution-mode">
        {restored.has(language) ? ui('Draft restored from this tab.') : ui('Draft saved in this tab.')} {ui('Not submitted.')}
      </p>}
      <Suspense fallback={<p role="status">{ui('Loading code editor...')}</p>}>
        <SolutionEditor key={language} config={config} edits={edits} onChange={update} busy={!!busy} />
      </Suspense>
      <div className="solution-console">
        <label className="field">{ui('Standard input')} {problem.ide_queue
          ? <textarea maxLength={65536} value={input} onChange={event => {
            setInput(event.target.value); setOutput(undefined); setError('')
          }} />
          : <input maxLength={64} value={input} onChange={event => {
            setInput(event.target.value); setOutput(undefined); setError('')
          }} />}
        </label>
        <div>{ui('Standard output')}<pre aria-live="polite">{output === undefined ? ui('Run code to see output.') : output || ui('No output.')}</pre></div>
        <div>{ui('Public test results')}<pre aria-live="polite">{ui(tests) || ui('No tests run yet.')}</pre></div>
      </div>
      <div className="solution-actions">
        <button className="button button-secondary" disabled={invalidUpload} onClick={() => perform('RUN_CODE')}>{ui('Run code')}</button>
        <button className="button button-secondary" disabled={invalidUpload} onClick={() => perform('RUN_TEST')}>{ui('Run public tests')}</button>
        <button className="button button-primary" disabled={invalidUpload || !!waitMessage} onClick={() => setConfirm('submit')}>{ui('Submit solution')}</button>
      </div>
    </fieldset>
    {confirm && <ClassModal title={confirm === 'submit' ? ui('Submit solution?') : ui('Reset code?')} close={() => setConfirm(undefined)}>
      <strong>{problem.title} · {deliveryCode(row.id)}</strong>
      <p className="class-info solution-confirm">{confirm === 'submit'
        ? ui('Submit this') + ' ' + labels[language] + ' ' + ui('solution? You cannot replace it after submission.')
        : ui('Discard your changes to the {language} draft? This cannot be undone.').replace('{language}', labels[language])}</p>
      <div className="class-dialog-actions">
        <button type="button" data-initial className="button button-secondary" onClick={() => setConfirm(undefined)}>{ui('Cancel')}</button>
        <button type="button" className={'button ' + (confirm === 'submit' ? 'button-primary' : 'class-danger')}
          onClick={() => {
            setConfirm(undefined)
            if (confirm === 'submit') void perform('SUBMIT')
            else update({})
          }}>{confirm === 'submit' ? ui('Confirm submission') : ui('Reset draft')}</button>
      </div>
    </ClassModal>}
    {error && <p role="alert" className="field-error">{ui(error)}</p>}
    {waitMessage && <p role="status">{ui(waitMessage)}</p>}
    {busy && <p className="page-description" role="status">{ui(busy)}</p>}
  </div>
}
