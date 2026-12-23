import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { samples } from '../../../../../../contracts/staging-samples.mjs'
import type { V2Client } from '../../../app/workspace.ts'
import { ApiError } from '../../../shared/api/errors.ts'
import type { Delivery, Receipt, StudentAssignment } from '../../../shared/api/v2/types.ts'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { ProblemViewer } from '../../../shared/components/problem-editor/ProblemViewer.tsx'
import { formatDateTime } from '../../../shared/display.ts'
import { Examples } from '../../../mocks/AssignmentGrading.tsx'
import { SourceEditor } from '../../../mocks/SourceEditor.tsx'
import { assemble, sections } from '../../../mocks/editorModel.ts'
import { labels } from '../../../mocks/languages.ts'
import '../../../mocks/languages.css'
import { canSubmit, extension, percentage, readSolution, sourceEdits } from './solution.ts'

type Props = { api: V2Client; id: string }
type Loaded = { row: Delivery; problem: StudentAssignment; submitted: boolean }

async function load({ api, id }: Props, signal: AbortSignal): Promise<Loaded> {
  const row = (await api.myDeliveries(signal)).find(item => item.id === id)
  if (!row) throw new ApiError('', 403)
  if (row.status === 'SCHEDULED') throw new ApiError('', 409, 'NOT_OPEN')
  const problem = await api.openAssignment(id, signal)
  const submitted = await api.myResult(id, signal).then(() => true, error => {
    if (error instanceof ApiError && error.status === 404 && error.code === 'NOT_FOUND') return false
    throw error
  })
  return { row, problem, submitted }
}

export default function V2Submission({ api, id }: Props) {
  const [attempt, retry] = useState(0)
  const [data, setData] = useState<Loaded>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setError('')
    setData(undefined)
    void load({ api, id }, signal).then(result => {
      if (!signal.aborted) setData(result)
    }).catch(cause => {
      if (!signal.aborted) setError(cause instanceof ApiError && cause.code === 'NOT_OPEN'
        ? 'This assignment is not open yet.' : 'Cannot verify assignment access or submission status.')
    })
    return () => controller.abort()
  }, [api, id, attempt])
  const refresh = () => retry(n => n + 1)
  return <>
    <Link className="text-link" to="/student/assignments">Back to my assignments</Link>
    {error ? <p role="alert">{error} <button className="button button-secondary" onClick={refresh}>Refresh</button></p>
      : !data ? <p role="status">Checking submission status…</p>
      : <>
        <PageHeader title={data.problem.title} description={'Due ' + formatDateTime(data.row.deadline_at)} />
        <Panel title="Problem statement" className="submit-panel">
          <ProblemViewer value={data.problem.statement} format={data.problem.format} />
          {!!data.problem.public_tests.length && <><h3>Public test cases</h3><Examples tests={data.problem.public_tests} /></>}
        </Panel>
        <Panel title="Your solution" className="submit-panel">
          {data.submitted ? <p role="status">Already submitted. No further submission is needed.{' '}
            <Link className="text-link" to={'/student/assignments/' + id + '/result'}>View result</Link></p>
            : <Editor api={api} data={data} refresh={refresh} />}
        </Panel>
      </>}
  </>
}

function Editor({ api, data: { row, problem }, refresh }: { api: V2Client; data: Loaded; refresh: () => void }) {
  const [index, select] = useState(0)
  const config = problem.languages[index]
  const { language } = config
  const [drafts, setDrafts] = useState<Record<string, Record<number, string>>>({})
  const edits = drafts[language] ?? {}
  const [input, setInput] = useState('2 3')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [invalidUpload, setInvalidUpload] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [receipt, setReceipt] = useState<Receipt>()
  const [open, setOpen] = useState(() => canSubmit(row, Date.now()))
  const active = useRef<AbortController | null>(null)
  useEffect(() => {
    const timer = window.setInterval(() => setOpen(current => current && canSubmit(row, Date.now())), 1000)
    return () => { window.clearInterval(timer); active.current?.abort() }
  }, [row])

  function clear() {
    setError('')
    setMessage('')
    setInvalidUpload(false)
  }
  function update(next: Record<number, string>) {
    clear()
    setDrafts({ ...drafts, [language]: next })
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

  async function perform(action: 'RUN_CODE' | 'RUN_TEST' | 'SUBMIT') {
    if (active.current || busy || uncertain || invalidUpload || receipt) return
    clear()
    let source_code: string
    try {
      source_code = assemble(sections(config), edits)
      sourceEdits(config, source_code)
    } catch (cause) {
      return setError(cause instanceof Error ? cause.message : 'Check your source.')
    }
    if (action === 'RUN_CODE' && (!/^-?\d{1,4}\s+-?\d{1,4}$/.test(input.trim()) ||
        input.trim().split(/\s+/).some(n => Math.abs(Number(n)) > 1000)))
      return setError('Enter two integers between -1000 and 1000.')
    const submit = action === 'SUBMIT'
    if (submit && !window.confirm('Submit this ' + labels[language] + ' solution? You cannot replace it.')) return
    if (!canSubmit(row, Date.now())) return setOpen(false)
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    setBusy(submit ? 'Submitting…' : 'Running simulation…')
    try {
      const key = crypto.randomUUID()
      if (submit) {
        const file = new File([source_code], 'solution' + extension(config), { type: 'text/plain' })
        setReceipt(await api.submit(row.id, { language, file }, key))
        return
      }
      const { run_id } = await api.tryCode(row.id, action === 'RUN_CODE'
        ? { language, source_code, mode: action, input } : { language, source_code, mode: action }, key)
      for (let i = 0; i < 15 && !signal.aborted; i++) {
        const result = await api.runStatus(row.id, run_id, signal)
        if (result.status === 'FAILED') return setError('Simulation failed.')
        if (result.status === 'DONE') {
          if (action === 'RUN_CODE' && result.output !== undefined) return setMessage('Output: ' + result.output)
          if (action === 'RUN_TEST' && result.passed !== undefined)
            return setMessage('Public tests passed: ' + percentage(result.passed, result.total))
          return setError('Unexpected simulation result.')
        }
        await new Promise(resolve => setTimeout(resolve, 800))
      }
      if (!signal.aborted) setError('Simulation is taking too long. Try again later.')
    } catch (cause) {
      if (signal.aborted) return
      if (cause instanceof ApiError && cause.code === 'SYNTHETIC_SAMPLE_REQUIRED')
        setError('Only supported synthetic samples are accepted. Load a compatible sample.')
      else if (cause instanceof ApiError && cause.code === 'WINDOW_CLOSED') setOpen(false)
      else if (submit && (!(cause instanceof ApiError) || ![400, 422, 429].includes(cause.status))) setUncertain(true)
      else setError('Request failed. Check your input and try again.')
    } finally {
      active.current = null
      setBusy('')
    }
  }

  if (receipt) return <div role="status" className="mock-example">
    <h3>Submission received</h3><p>{receipt.submission_id}</p>
    <p>{labels[receipt.language]} · {formatDateTime(receipt.accepted_at)}</p>
    <Link className="text-link" to={'/student/assignments/' + row.id + '/result'}>View result</Link>
  </div>
  if (uncertain || (!open && !busy)) return <>
    <p role="status">{uncertain ? 'Submission not confirmed. Check the server before trying again.' : 'Submissions closed.'}</p>
    <button className="button button-secondary" onClick={refresh}>Check status</button>
  </>
  return <>
    <p>Mock simulation only. The server matches supported sum samples without executing your code.</p>
    <fieldset className="mock-fields" disabled={!!busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <div className="mock-choices">
        <label className="field">Language <select aria-label="Language" value={index} onChange={event => { clear(); select(Number(event.target.value)) }}>
          {problem.languages.map((item, i) => <option key={item.language} value={i}>{labels[item.language]}</option>)}
        </select></label>
        {samples[language].map((text, i) => {
          let sample: Record<number, string>
          try { sample = sourceEdits(config, text) } catch { return null }
          return <button key={i} className="button button-secondary" onClick={() => update(sample)}>
            Load sample {String.fromCharCode(65 + i)}
          </button>
        })}
      </div>
      <label className="field">Load file into editor (UTF-8, up to 256 KiB)
        <input type="file" accept={extension(config)} onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void upload(file)
        }} />
      </label>
      {invalidUpload && <button className="button button-secondary" onClick={clear}>Keep previous code</button>}
      <SourceEditor key={language} config={config} edits={edits} onEdit={(i, value) => update({ ...edits, [i]: value })} />
      <label className="field">Standard input <input maxLength={64} value={input} onChange={event => {
        setInput(event.target.value); setMessage('')
      }} /></label>
      <div className="mock-choices">
        <button className="button button-secondary" disabled={invalidUpload} onClick={() => perform('RUN_CODE')}>Run code</button>
        <button className="button button-secondary" disabled={invalidUpload} onClick={() => perform('RUN_TEST')}>Run public tests</button>
        <button className="button button-primary" disabled={invalidUpload} onClick={() => perform('SUBMIT')}>Submit solution</button>
      </div>
    </fieldset>
    {error && <p role="alert" className="field-error">{error}</p>}
    <p className="page-description" role="status">{busy || message}</p>
  </>
}
