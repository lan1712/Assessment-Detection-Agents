import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { SourceEditor } from './SourceEditor.tsx'
import { approve, initialAuthoring, resetVerification, rubricError, testError, type Authoring } from './authoring.ts'
import { Examples, GradingSummary, RubricEditor, TestEditor } from './AssignmentGrading.tsx'
import { assemble, configure, formatRanges, sections, sourceError } from './editorModel.ts'
import { StudentAssignments } from './StudentAssignments.tsx'
import { StudentResults } from './StudentResults.tsx'
import { ownResults } from './studentResults.ts'
import { useAuth } from '../features/auth/useAuth.ts'
import { SourcePreview, SourceText, useSourcePreview } from '../features/student/submissions/SourcePreview.tsx'
import { SourceDrop } from '../shared/components/SourceDrop.tsx'
import { Panel } from '../shared/components/Panel.tsx'
import { PageHeader } from '../shared/components/PageHeader.tsx'
import { accept, checkFile, draftConfigs, extensions, filterAssignments, labels, languages, optionsFor } from './languages.ts'
import type { Assignment, Language, Demo, Draft } from './languages.ts'
import { ProblemViewer } from '../shared/components/problem-editor/ProblemViewer.tsx'
import { ProblemPreview } from '../shared/components/problem-editor/ProblemPreview.tsx'
import { statementHtml, statementText } from '../shared/components/problem-editor/statement.ts'
import './languages.css'

import { readDemo, saveDrafts, saveShared, withStoreLock } from './sharedStore.ts'
import { readSchedule, studentItems, type StudentItem } from './deliveries.ts'
import { useMockStore, useScheduleClock } from './useMockStore.ts'

const ProblemEditor = lazy(() => import('../shared/components/problem-editor/ProblemEditor.tsx'))

function Choices({ values, active, choose }: { values: Language[]; active?: Language; choose: (lang: Language) => void }) {
  return <div className="mock-choices">{values.map(lang =>
    <button type="button" key={lang} aria-pressed={lang === active} className={'button ' + (lang === active ? 'button-primary' : 'button-secondary')}
      onClick={() => choose(lang)}>{labels[lang]}</button>)}</div>
}

const steps = ['Assignment details', 'Rubric', 'Test cases', 'Review']
const descriptions = ['Students choose one of the allowed languages.', 'Distribute 10 points across the grading criteria.',
  'Verify and select the cases to include. Only selected public cases appear to students.',
  'Check the problem and grading before approval. Unselected tests will be discarded.']

function Create({ owner, draft }: { owner: string; draft?: Draft }) {
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [authoring, setAuthoring] = useState(() => draft?.authoring ?? initialAuthoring())
  const [busy, setBusy] = useState(false)
  const [needsCheck, setNeedsCheck] = useState(false)
  const wizard = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<Language[]>(draft?.languages.map(o => o.language) ?? [...languages])
  const [active, setActive] = useState<Language>(selected[0])
  const [templates, setTemplates] = useState(() => {
    const initial = { cpp: '', python: '', ...draft?.templates }
    for (const o of draftConfigs(draft)) initial[o.language] = o.template
    return initial
  })
  const [rangeInputs, setRangeInputs] = useState(() => {
    const values = { cpp: '', python: '' }
    for (const option of draftConfigs(draft)) values[option.language] = formatRanges(option.editable_lines)
    return draft?.rangeInputs ?? values
  })
  const activeConfig = optionsFor([active], templates)[0]
  let rangeError = ''
  try { configure(activeConfig, rangeInputs[active]) }
  catch (cause) { rangeError = cause instanceof Error ? cause.message : 'Invalid lines.' }
  const [title, setTitle] = useState(draft?.title ?? '')
  const [html, setHtml] = useState(() => statementHtml(draft?.statement ?? '', draft?.format))
  const [preview, setPreview] = useState(false)
  const [saved, setSaved] = useState(Boolean(draft))
  const [error, setError] = useState('')
  const [id] = useState(() => draft?.id ?? crypto.randomUUID())
  const dirty = useRef(false)

  function assignment(classOnly: boolean): Assignment {
    return {
      id, owner, classOnly, title: title.trim(), statement: statementHtml(html, 'HTML'), format: 'HTML',
      languages: optionsFor(selected, templates).map(o => configure(o, rangeInputs[o.language], true)),
    }
  }

  function detailsError() {
    const item = assignment(false)
    if (!item.title || !statementText(item.statement)) return 'Enter a title and problem statement.'
    for (const option of item.languages) {
      try { configure(option, rangeInputs[option.language]) }
      catch (cause) {
        setActive(option.language)
        return labels[option.language] + ': ' + (cause instanceof Error ? cause.message : 'Check editable lines.')
      }
    }
    return ''
  }

  function go(next: number, validateCurrent = false) {
    const checks = [detailsError, () => rubricError(authoring.rubric), () => testError(authoring.tests)]
    let message = ''
    // Draft sections can be edited out of order. Review requires all three.
    for (let i = next === 3 ? 0 : validateCurrent ? step : next; i < next; i++) {
      message = checks[i]()
      if (message) { next = i; break }
    }
    setError(message)
    setStep(next)
    wizard.current?.scrollIntoView({ block: 'start' })
    wizard.current?.focus({ preventScroll: true })
    return !message
  }

  function updateGrading(patch: Partial<Authoring>) {
    changed()
    if (patch.tests) setNeedsCheck(false)
    setAuthoring({ ...authoring, ...patch })
  }

  function updateStatement(value: string) {
    if (step !== 0 || value === html) return
    changed()
    if (authoring.tests.some(t => t.verified) && statementHtml(value, 'HTML') !== statementHtml(html, 'HTML')) {
      setAuthoring({ ...authoring, tests: resetVerification(authoring.tests) })
      setNeedsCheck(true)
    }
    setHtml(value)
  }

  async function persist(open: boolean, classOnly = false) {
    if (open && (busy || step !== 3 || !go(3))) return
    const item = assignment(classOnly)
    if (open) {
      item.grading = approve(authoring)
      setBusy(true)
    }
    try {
      const save = () => {
        const demo = readDemo()
        demo.drafts = (demo.drafts ?? []).filter(d => d.owner !== owner)
        if (open) {
          if (demo.items.some(row => row.id === id)) throw new Error()
          demo.items.unshift(item)
          saveShared(demo)
        }
        else {
          const inactive = optionsFor([...languages], templates)
            .map(o => configure(o, rangeInputs[o.language], true))
            .filter(o => !selected.includes(o.language))
          demo.drafts.push({ ...item, inactive, rangeInputs, authoring })
        }
        saveDrafts(demo.drafts)
      }
      if (open) await withStoreLock(save)
      else save()
    } catch {
      setBusy(false)
      setError('Could not save in this tab. Check browser storage.')
      return
    }
    dirty.current = false
    if (open) navigate((classOnly ? '/lecturer/deliveries?assignment=' : '/lecturer/assignments/') + item.id)
    else setSaved(true)
  }

  function changed() {
    dirty.current = true
    setSaved(false)
    setError('')
  }

  // Debounce edits; flush the most recent draft on reload or route changes.
  const flush = useRef(() => {})
  useEffect(() => {
    flush.current = () => { if (dirty.current) persist(false) }
    const timer = window.setTimeout(flush.current, 600)
    return () => window.clearTimeout(timer)
  }, [title, html, selected, templates, rangeInputs, authoring, saved])
  useEffect(() => {
    const save = () => flush.current()
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [])

  return <div ref={wizard} tabIndex={-1} className="mock-wizard">
    <div className="stepper" aria-label="Assignment setup steps">
      {steps.map((label, i) => <button type="button" key={label} disabled={busy}
        className={'step-item' + (i === step ? ' is-current' : '')} aria-current={i === step ? 'step' : undefined}
        onClick={() => go(i)}><span>{i + 1}</span>{label}</button>)}
    </div>
    <Panel title={steps[step]} description={descriptions[step]}>
    <form className="mock-fields" noValidate onSubmit={event => { event.preventDefault(); if (step < 3) go(step + 1, true) }}>
      <div hidden={step !== 0}><div className="mock-fields">
      <label className="field">Assignment title<input name="title" value={title} required maxLength={255}
        onChange={event => { changed(); setTitle(event.target.value) }} /></label>
      <div className="problem-tools">
        <h3>Problem statement</h3>
        <button className="button button-secondary" id="preview-statement" type="button" onClick={() => setPreview(!preview)}>
          {preview ? 'Back to editor' : 'Preview as Student'}
        </button>
      </div>
      {preview && <ProblemPreview title={title} html={html} />}
      <div hidden={preview}>
        <Suspense fallback={<p role="status">Loading editor...</p>}>
          <ProblemEditor value={html} onChange={updateStatement} />
        </Suspense>
      </div>
      <fieldset className="wizard-fields"><legend>Allowed languages</legend>
        <div className="mock-choices">{languages.map(lang => <label key={lang}>
          <input type="checkbox" checked={selected.includes(lang)} disabled={selected.length === 1 && selected.includes(lang)}
            onChange={e => {
              const next = languages.filter(l => l === lang ? e.target.checked : selected.includes(l))
              changed()
              setSelected(next)
              setActive(e.target.checked ? lang : next[0])
            }} /> {labels[lang]} ({extensions[lang]})</label>)}</div>
      </fieldset>
      <Choices values={selected} active={active} choose={setActive} />
      <label className="field">{labels[active]} starter code (optional)
        <textarea className="mock-code" rows={7} spellCheck={false} value={templates[active]}
          onChange={e => { changed(); setTemplates({ ...templates, [active]: e.target.value }) }} />
      </label>
      {templates[active] ? <>
        <label className="field">Editable lines for {labels[active]}
          <input name="ranges" placeholder="For example: 2-4, 7" value={rangeInputs[active]}
            onChange={event => { changed(); setRangeInputs({ ...rangeInputs, [active]: event.target.value }) }} />
        </label>
        <div className="ide-controls">
          <span>Use line numbers or ranges. All other lines stay locked.</span>
          <button type="button" className="text-link" onClick={() => {
            changed()
            setRangeInputs({ ...rangeInputs, [active]: '1-' + templates[active].split(/\r\n?|\n/).length })
          }}>Allow all lines</button>
        </div>
        {rangeError ? <><p className="field-error">{rangeError}</p><SourceText text={templates[active]} /></>
          : <SourceEditor config={configure(activeConfig, rangeInputs[active])} preview edits={{}} onEdit={() => {}} />}
      </> : <span className="ide-controls">No starter code. Students can write freely.</span>}
      </div></div>
      {step === 1 && <RubricEditor rows={authoring.rubric} onChange={rubric => updateGrading({ rubric })} />}
      {step === 2 && <TestEditor tests={authoring.tests} onChange={tests => updateGrading({ tests })} />}
      {step === 3 && <>
        <ProblemPreview title={title.trim()} html={html} />
        {assignment(false).languages.map(option => <details key={option.language}>
          <summary>{labels[option.language]} · {option.template ? 'Editable lines: ' + formatRanges(option.editable_lines) : 'No starter code'}</summary>
          {option.template && <SourceText text={option.template} />}
        </details>)}
        <GradingSummary data={approve(authoring)} />
      </>}
      {needsCheck && <p role="status">The problem changed. Verify your test cases again before approval.</p>}
      {error && !(step === 1 && error === rubricError(authoring.rubric)) && <p role="alert" className="field-error">{error}</p>}
      {saved && <p role="status">Draft saved in this tab. Only you can see it in the demo.</p>}
      <div className="form-actions">
        {step > 0 && <button type="button" disabled={busy} className="button button-secondary" onClick={() => go(step - 1)}>Back</button>}
        {step < 3 ? <button type="submit" className="button button-primary">Next: {steps[step + 1]}</button> : <>
          <button type="button" disabled={busy} onClick={() => void persist(true, true)} className="button button-primary">Approve and assign to classes</button>
          <button type="button" disabled={busy} onClick={() => void persist(true)} className="button button-secondary">Open mock assignment for everyone</button>
        </>}
        <button type="button" disabled={busy} onClick={() => { setError(''); persist(false) }} id="save-draft" className="button button-secondary">Save draft</button>
      </div>
    </form>
    </Panel>
  </div>
}

function Detail({ item, student, receipts, grading }: { item: StudentItem; student?: string; receipts: Demo['receipts']; grading?: Authoring }) {
  const [lang, setLang] = useState<Language | undefined>(!student || item.languages.length === 1 ? item.languages[0].language : undefined)
  const [editing, setEditing] = useState(true)
  const [solutions, setSolutions] = useState<Record<Language, Record<number, string>>>({ cpp: {}, python: {} })
  const [file, setFile] = useState<File | null>(null)
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState('')
  const receipt = receipts.find(r => r.assignmentId === item.id && r.student === student)
  const preview = useSourcePreview(file)
  const current = receipt?.language ?? lang
  const option = item.languages.find(o => o.language === current)

  const edits = solutions[lang ?? 'cpp']
  let source: string | undefined
  if (editing && option && student && !receipt && !item.closed) {
    try { source = assemble(sections(option), edits) }
    catch { /* SourceEditor explains invalid or missing template permissions. */ }
  } else if (!editing && typeof preview === 'string') source = preview
  const problem = option && source !== undefined ? sourceError(option, source) : ''
  const ready = source !== undefined && !problem

  function pick(next: Language) {
    if (next === lang || (file && !window.confirm('Switch language and remove the selected file?'))) return
    setLang(next)
    setFile(null)
    setChecked(false)
    setError('')
  }

  async function submit() {
    if (!student || !lang || !checked || !ready || source === undefined) return
    const upload = editing ? new File([source], 'solution' + extensions[lang], { type: 'text/plain' }) : file
    if (!upload) return
    try {
      await withStoreLock(() => {
        const demo = readDemo()
        const current = studentItems(readSchedule(demo.items), student, Date.now()).find(row => row.id === item.id)
        if (!current || current.closed) throw new Error('This assignment is no longer open.')
        const config = current.languages.find(o => o.language === lang)
        if (!config) throw new Error('This language is no longer available.')
        const invalid = sourceError(config, source)
        if (invalid) throw new Error(invalid)
        const saved = accept(current, demo.receipts, student, lang, upload)
        demo.receipts.push(saved)
        saveShared(demo)
      })
      setFile(null)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save receipt.') }
  }

  return <>
    {!student && <p><Link className="button button-primary" to={'/lecturer/deliveries?assignment=' + item.id}>Assign to classes</Link></p>}
    {item.deadline && <p>{item.className} · Deadline: {new Date(item.deadline).toLocaleString()}</p>}
    {item.closed && <p role="status">Submissions closed.</p>}
    <Panel title="Problem statement" className="submit-panel">
      <div className="mock-fields">
        <ProblemViewer value={item.statement} format={item.format} />
        {student && !!item.public_tests?.length && <><h3>Public test cases</h3><Examples tests={item.public_tests} /></>}
        {!receipt && <Choices values={item.languages.map(o => o.language)} active={lang} choose={pick} />}
        {option && (!student || !editing || item.closed || receipt) ? <><strong>{labels[option.language]} starter code</strong>
          {option.template ? <SourceText text={option.template} /> : <p>No starter code provided.</p>}</>
          : !option && <p>Select a language to view its starter code.</p>}
      </div>
    </Panel>
    {!student && grading && <Panel title="Approved grading"><GradingSummary data={grading} /></Panel>}
    {!student && <p className="body-copy">Check Class deliveries for the schedule. Use a separate Student tab to test access.</p>}
    {receipt ? <Panel title="Mock submission received" className="submit-panel">
      <p role="status">{receipt.filename} · {labels[receipt.language]} · No more submissions allowed.</p>
      <Link className="text-link" to={'/student/assignments/' + encodeURIComponent(item.id) + '/result'}>View result</Link>
    </Panel> : student && !item.closed && lang && option && <Panel className="submit-panel" title="Submit solution" description="One submission per student, even if you switch languages.">
      <div className="mock-fields">
        <div className="mock-choices" role="group" aria-label="Solution input">
          {[true, false].map(mode => <button key={String(mode)} type="button" aria-pressed={mode === editing}
            className={'button ' + (mode === editing ? 'button-primary' : 'button-secondary')}
            onClick={() => { setEditing(mode); setError(''); setChecked(false) }}>
            {mode ? 'Write code' : 'Upload file'}
          </button>)}
        </div>
        {editing ? <>
          <SourceEditor key={lang} config={option} edits={edits} onEdit={(index, value) => {
            setSolutions({ ...solutions, [lang]: { ...edits, [index]: value } })
            setChecked(false); setError('')
          }} />
          <div className="ide-controls">
            <span>Edits stay on this page only. No code is executed.</span>
            <button type="button" className="text-link" disabled={!Object.keys(edits).length} onClick={() => {
              if (!window.confirm('Discard your ' + labels[lang] + ' edits and restore the starter?')) return
              setSolutions({ ...solutions, [lang]: {} }); setChecked(false); setError('')
            }}>Reset code</button>
          </div>
        </> : <SourceDrop id="mock-source" accept={extensions[lang]} title={file?.name ?? 'Drop a source file or click to select'}
          hint={'One UTF-8 ' + extensions[lang] + ' file · up to 256 KiB'} onFiles={files => {
            const problem = files.length === 1 ? checkFile(lang, files[0]) : 'Choose one file only.'
            setError(problem)
            setChecked(false)
            setFile(problem ? null : files[0])
          }} />}
        {error && <p role="alert" className="field-error">{error}</p>}
        {!editing && file && <SourcePreview text={preview} />}
        {problem && (source || !editing || Object.keys(edits).length > 0) && <p role="alert" className="field-error">{problem}</p>}
        {ready && <label><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} /> I reviewed this {editing ? 'code' : 'file'}.</label>}
        <div className="form-actions"><button className="button button-primary" disabled={!checked || !ready} onClick={submit}>{editing ? 'Submit mock code' : 'Submit mock file'}</button></div>
      </div>
    </Panel>}
  </>
}

export default function LanguageWorkspace({ create = false, results = false }: { create?: boolean; results?: boolean }) {
  const { user, mode } = useAuth()
  const revision = useMockStore()
  const now = useScheduleClock(user?.role === 'student')
  const { search } = useLocation()
  const { assignmentId } = useParams()
  const [filter, setFilter] = useState<Language | 'all'>('all')
  const [query, setQuery] = useState('')
  if (!user || mode !== 'mock') return null
  if (!revision) return <p role="status">Loading assignments...</p>
  if (revision < 0) return <p role="alert">Cannot load browser storage.</p>
  const lecturer = user.role === 'lecturer'
  const base = '/' + user.role + '/assignments'
  const username = user.username.toLowerCase()
  let demo: Demo
  let items: StudentItem[]
  try {
    demo = readDemo()
    items = lecturer ? demo.items.filter(i => !i.owner || i.owner === username)
      : studentItems(readSchedule(demo.items), username, now)
  } catch { return <p role="alert">Cannot read mock assignments in this browser.</p> }
  if (!lecturer && results) {
    return <StudentResults rows={ownResults(items, demo.receipts, username)} assignmentId={assignmentId} />
  }
  if (!lecturer && !assignmentId) {
    return <StudentAssignments items={items} receipts={demo.receipts} username={username} now={now} />
  }
  const draft = lecturer ? demo.drafts?.find(d => d.owner === username) : undefined
  const item = items.find(i => i.id === assignmentId)
  const matches = filterAssignments(items, query, filter)
  return <>
    <PageHeader eyebrow="Mock workspace" title={create ? 'Create assignment' : assignmentId ? item?.title ?? 'Assignment unavailable' : 'Assignments'}
      description="Synthetic data only. Shared across tabs in this browser, not sent to the server. No code runs."
      action={create || assignmentId ? <Link className="button button-secondary" to={lecturer ? base : base + search}>All assignments</Link>
        : lecturer && <Link className="button button-primary" to={base + '/new'}>{draft ? 'Resume draft' : 'Create assignment'}</Link>} />
    {create && lecturer ? <Create key={username} owner={username} draft={draft} /> : assignmentId ?
      item && <Detail key={JSON.stringify([username, item.id, user.role])} item={item}
        receipts={demo.receipts.filter(r => r.student === username)}
        grading={lecturer ? demo.items.find(row => row.id === item.id)?.grading : undefined} student={lecturer ? undefined : username} /> :
      <Panel title="Assignment library" className="submit-panel">
        <div className="form-grid">
          <label className="field">Search assignments<input type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>
          <label className="field">Language<select value={filter} onChange={e => setFilter(e.target.value as Language | 'all')}>
            <option value="all">All languages</option><option value="cpp">C++</option><option value="python">Python</option>
          </select></label>
        </div>
        {!matches.length && <p role="status">No matching assignments.</p>}
        {matches.map(i => <div className="mock-row" key={i.id}>
          <Link className="text-link" to={base + '/' + i.id}>{i.title}</Link>
          {lecturer && <Link className="text-link" to={'/lecturer/deliveries?assignment=' + i.id}>Assign to classes</Link>}
          <span>{i.languages.map(o => labels[o.language]).join(' / ')}</span>
        </div>)}
      </Panel>}
  </>
}
