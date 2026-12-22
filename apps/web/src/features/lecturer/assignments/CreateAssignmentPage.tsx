import { formatDateTime } from '../../../shared/display.ts'
import { useContext, useEffect, useState } from 'react'
import { useBlocker, useNavigate, useParams } from 'react-router'
import { LeaveWarning } from '../../../layouts/AppShell.tsx'
import { useAuth } from '../../auth/useAuth.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { createDraft, getAssignment, hasCorrectness, openAssignment, replaceRubric, replaceTestCases, updateDraft } from './assignment.api.ts'
import { assignmentDraftResumeStep, invalidateWizardProgress, MAX_TEST_CASES } from './assignmentWizardProgress.ts'
import type { AssignmentDraftInput, AssignmentRubricCriterion, AssignmentSummary, AssignmentTestCase } from './assignment.types.ts'

type TestCaseFormValue = AssignmentTestCase
type RubricFormValue = AssignmentRubricCriterion

const steps = ['Basic info', 'Test cases', 'Rubric', 'Review']

function rubricScoreCents(value: string): number | null {
  if (!/^(?:[0-9](?:\.\d{1,2})?|10(?:\.0{1,2})?)$/.test(value)) return null
  const [whole, fraction = ''] = value.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

export function CreateAssignmentPage() {
  const { assignmentId } = useParams()
  return <Wizard key={assignmentId} assignmentId={assignmentId} />
}

export function JoinCode({ code }: { code: string }) {
  const [message, setMessage] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setMessage('Code copied.')
    } catch {
      setMessage('Clipboard unavailable. Select the code above and copy it manually.')
    }
  }
  return <div className="join-code-result">
    <label htmlFor="student-join-code">Student join code</label>
    <input id="student-join-code" readOnly value={code} onFocus={event => event.currentTarget.select()} />
    <button className="button button-secondary" type="button" onClick={copy}>Copy code</button>
    <span aria-live="polite">{message}</span>
    <small>Save this code before leaving. It will not be shown again.</small>
  </div>
}

function useLeaveWarning(message: string) {
  const setWarning = useContext(LeaveWarning)
  useBlocker(({ currentLocation, nextLocation }) => Boolean(message) &&
    currentLocation.pathname !== nextLocation.pathname && !nextLocation.state?.signedOut && !window.confirm(message))
  useEffect(() => {
    if (!message) return
    setWarning(message)
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
      setWarning('')
    }
  }, [message, setWarning])
}

function Wizard({ assignmentId }: { assignmentId?: string }) {
  const navigate = useNavigate()
  const { mode, accessToken } = useAuth()
  const [step, setStep] = useState(0)
  const [highestStep, setHighestStep] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<AssignmentSummary | null>(null)
  const [loadingDraft, setLoadingDraft] = useState(Boolean(assignmentId))
  const [draftLoadError, setDraftLoadError] = useState<string | null>(null)
  const [joinCode, setJoinCode] = useState<string | null>(null)
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const [title, setTitle] = useState('')
  const [language, setLanguage] = useState<AssignmentDraftInput['language']>('cpp')
  const [deadlineLocal, setDeadlineLocal] = useState('')
  const [statement, setStatement] = useState('')
  const [templateCode, setTemplateCode] = useState('')
  const [testCases, setTestCases] = useState<TestCaseFormValue[]>([{ input_text: '', expected_output: '', is_public: true }])
  const [criteria, setCriteria] = useState<RubricFormValue[]>([])
  const [dirtySteps, setDirtySteps] = useState<number[]>([])
  const dirty = dirtySteps.length > 0
  useLeaveWarning(busy ? 'A save is in progress. Leave without waiting for confirmation?'
    : dirty ? 'Leave this assignment? Unsaved changes will be lost.' : '')

  function markChanged(section: number) {
    setDirtySteps(current => current.includes(section) ? current : [...current, section])
    setHighestStep(current => invalidateWizardProgress(current, section))
  }

  useEffect(() => {
    if (!assignmentId || mode !== 'api' || !accessToken) {
      setLoadingDraft(false)
      return
    }
    let cancelled = false
    setLoadingDraft(true)
    setDraftLoadError(null)
    void getAssignment(accessToken, assignmentId).then(detail => {
      if (cancelled) return
      if (detail.assignment.status !== 'DRAFT') throw new Error('Only DRAFT assignments can be edited.')
      setDraft(detail.assignment)
      setTitle(detail.assignment.title)
      setLanguage(detail.assignment.language)
      setDeadlineLocal(localDateTimeInput(detail.assignment.deadline_at))
      setStatement(detail.statement)
      setTemplateCode(detail.template_code)
      setTestCases(detail.test_cases)
      setCriteria(detail.rubric)
      const resumeStep = assignmentDraftResumeStep(detail.test_cases.length, hasCorrectness(detail.rubric) ? detail.rubric.length : 0)
      setStep(resumeStep)
      setHighestStep(resumeStep)
    }).catch(cause => {
      if (!cancelled) setDraftLoadError(cause instanceof Error ? cause.message : 'Could not load this draft.')
    }).finally(() => {
      if (!cancelled) setLoadingDraft(false)
    })
    return () => { cancelled = true }
  }, [accessToken, assignmentId, mode])

  if (mode !== 'api' || !accessToken) {
    return <>
      <PageHeader eyebrow="Lecturer workspace" title="Create assignment" description="Assignments are created through the backend API." />
      <FeedbackState kind="error" title="Backend sign-in required" message="Switch VITE_AUTH_MODE to api, then sign in with an active Lecturer account. This page does not create assignments from mock data." />
    </>
  }
  if (loadingDraft) return <><PageHeader eyebrow="Lecturer workspace" title="Edit assignment draft" /><FeedbackState kind="loading" title="Loading draft" message="Fetching the saved assignment content from the backend." /></>
  if (draftLoadError) return <><PageHeader eyebrow="Lecturer workspace" title="Edit assignment draft" /><FeedbackState kind="error" title="Draft could not be loaded" message={draftLoadError} action={{ label: 'Back to assignment details', onClick: () => navigate(`/lecturer/assignments/${assignmentId}`) }} /></>
  const apiToken = accessToken

  const rubricTotal = criteria.reduce((total, item) => total + (rubricScoreCents(item.max_score) ?? 0), 0)
  const rubricIsValid = hasCorrectness(criteria)
    && criteria.length <= 10
    && criteria.every(item => item.criterion_key.trim() && item.criterion_key === item.criterion_key.trim() && item.label.trim() && rubricScoreCents(item.max_score) !== null && (rubricScoreCents(item.max_score) ?? 0) > 0)
    && new Set(criteria.map(item => item.criterion_key)).size === criteria.length
    && rubricTotal === 1000

  function assignmentInput(): AssignmentDraftInput {
    const trimmedTitle = title.trim()
    const trimmedStatement = statement.trim()
    if (!trimmedTitle || trimmedTitle.length > 255) throw new Error('Enter a title up to 255 characters.')
    if (!trimmedStatement || trimmedStatement.length > 20_000) throw new Error('Enter a problem statement up to 20,000 characters.')
    if (templateCode && new TextEncoder().encode(templateCode).length > 262_144) throw new Error('Template code must be 256 KiB or smaller.')
    let deadline: string | null = null
    if (deadlineLocal) {
      const parsedDeadline = new Date(deadlineLocal)
      if (!Number.isFinite(parsedDeadline.getTime())) throw new Error('Choose a valid deadline.')
      deadline = parsedDeadline.toISOString()
    }
    return { title: trimmedTitle, statement: trimmedStatement, language, template_code: templateCode, deadline_at: deadline }
  }

  async function saveCurrentStep() {
    setError(null)
    setBusy(true)
    try {
      if (step === 0) {
        const input = assignmentInput()
        const saved = draft
          ? await updateDraft(apiToken, draft.id, input)
          : await createDraft(apiToken, input, idempotencyKey)
        setDraft(saved)
        setDirtySteps(current => current.filter(index => index !== 0))
        setHighestStep(current => Math.max(current, 1))
        setStep(1)
        return
      }

      if (!draft) throw new Error('Save the assignment details before continuing.')

      if (step === 1) {
        if (testCases.length === 0) throw new Error('Add at least one test case before continuing.')
        await replaceTestCases(apiToken, draft.id, testCases)
        setDirtySteps(current => current.filter(index => index !== 1))
        setHighestStep(current => Math.max(current, 2))
        setStep(2)
        return
      }

      if (step === 2) {
        if (!rubricIsValid) throw new Error('Rubric must include correctness and have 1–10 unique criteria, positive scores, and a total of exactly 10 points.')
        await replaceRubric(apiToken, draft.id, criteria)
        setDirtySteps(current => current.filter(index => index !== 2))
        setHighestStep(current => Math.max(current, 3))
        setStep(3)
        return
      }

      if (testCases.length > MAX_TEST_CASES) throw new Error('Remove extra test cases before opening this assignment.')
      if (!draft.deadline_at || new Date(draft.deadline_at).getTime() <= Date.now()) {
        throw new Error('Set a future deadline in Basic info before opening the assignment.')
      }
      const opened = await openAssignment(apiToken, draft.id)
      setDraft(opened.assignment)
      setJoinCode(opened.join_code)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the assignment. Try again.')
    } finally {
      setBusy(false)
    }
  }

  function updateTestCase(index: number, key: keyof TestCaseFormValue, value: string | boolean) {
    markChanged(1)
    setTestCases(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item))
  }

  function updateCriterion(index: number, key: keyof RubricFormValue, value: string) {
    markChanged(2)
    setCriteria(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item))
  }

  function markBasicInfoChanged() {
    markChanged(0)
  }

  function markTestCasesChanged() {
    markChanged(1)
  }

  return <>
    <PageHeader eyebrow="Lecturer workspace" title={joinCode ? draft!.title : assignmentId ? 'Edit assignment draft' : 'Create assignment'}
      description={joinCode ? undefined : assignmentId ? 'Resume the saved draft and continue configuring its evaluation.' : 'Save a draft, configure evaluation, then open it to receive a student join code.'} />
    {!joinCode && <div aria-label="Assignment setup steps" className="stepper">
      {steps.map((label, index) => <button
        aria-current={index === step ? 'step' : undefined}
        className={`step-item${index === step ? ' is-current' : ''}${index < highestStep ? ' is-complete' : ''}`}
        disabled={busy || joinCode !== null || index > highestStep}
        key={label}
        onClick={() => setStep(index)}
        type="button"
      ><span>{index + 1}</span>{label}</button>)}
    </div>}

    <Panel title={joinCode ? 'Assignment is open' : steps[step]} description={joinCode ? 'Share this one-time code with your students.' : `Step ${step + 1} of ${steps.length} · connected to Assignment API`} className="wizard-panel">
      {error && <div className="assignment-error" role="alert">{error}</div>}
      {joinCode && <JoinCode code={joinCode} />}
      {joinCode && draft && <div className="form-actions"><button type="button" className="button button-secondary"
        onClick={() => navigate('/lecturer/assignments/' + encodeURIComponent(draft.id))}>View assignment</button></div>}
      <fieldset className="wizard-fields" disabled={busy} hidden={Boolean(joinCode)}>

      {!joinCode && step === 0 && <div className="form-grid">
        <label className="field field-wide">Assignment title<input maxLength={255} onChange={event => { setTitle(event.target.value); markBasicInfoChanged() }} required value={title} /></label>
        <label className="field">Programming language<select onChange={event => { setLanguage(event.target.value as AssignmentDraftInput['language']); markBasicInfoChanged() }} value={language}><option value="cpp">C++</option><option value="python">Python</option></select></label>
        <label className="field">Deadline<input onChange={event => { setDeadlineLocal(event.target.value); markBasicInfoChanged() }} type="datetime-local" value={deadlineLocal} /><span className="field-hint">A future deadline is required before opening the assignment.</span></label>
        <label className="field field-wide">Problem statement<textarea maxLength={20_000} onChange={event => { setStatement(event.target.value); markBasicInfoChanged() }} required rows={5} value={statement} /></label>
        <label className="field field-wide">Starter code<textarea onChange={event => { setTemplateCode(event.target.value); markBasicInfoChanged() }} rows={5} value={templateCode} /></label>
      </div>}

      {!joinCode && step === 1 && <div className="assignment-form-list">
        {testCases.length > MAX_TEST_CASES && <p role="alert" className="field-error">This draft exceeds the {MAX_TEST_CASES}-case limit. Remove extra cases before saving.</p>}
        {testCases.map((item, index) => <fieldset className="assignment-form-card" key={index}>
          <legend>Test case {index + 1}</legend>
          <label className="field">Input<textarea onChange={event => updateTestCase(index, 'input_text', event.target.value)} rows={3} value={item.input_text} /></label>
          <label className="field">Expected output<textarea onChange={event => updateTestCase(index, 'expected_output', event.target.value)} rows={3} value={item.expected_output} /></label>
          <label className="assignment-checkbox"><input checked={item.is_public} onChange={event => updateTestCase(index, 'is_public', event.target.checked)} type="checkbox" /> Visible to students</label>
          <button className="button button-secondary button-small" disabled={testCases.length === 1} onClick={() => { setTestCases(current => current.filter((_, itemIndex) => itemIndex !== index)); markTestCasesChanged() }} type="button">Remove test case</button>
        </fieldset>)}
        <span className="body-copy" role="status">{testCases.length} of {MAX_TEST_CASES} test cases</span>
        <button className="button button-secondary" disabled={testCases.length >= MAX_TEST_CASES} onClick={() => { setTestCases(current => [...current, { input_text: '', expected_output: '', is_public: true }]); markTestCasesChanged() }} type="button">+ Add test case</button>
      </div>}

      {!joinCode && step === 2 && <div className="assignment-form-list">
        <p className="body-copy">Include the exact key <code>correctness</code>. All criteria must total 10 points.</p>
        {criteria.map((item, index) => <fieldset className="assignment-form-card rubric-form-card" key={index}>
          <legend>Criterion {index + 1}</legend>
          <label className="field">Key<input maxLength={64} onChange={event => updateCriterion(index, 'criterion_key', event.target.value)} value={item.criterion_key} /></label>
          <label className="field">Name<input maxLength={160} onChange={event => updateCriterion(index, 'label', event.target.value)} value={item.label} /></label>
          <label className="field">Description<textarea onChange={event => updateCriterion(index, 'description', event.target.value)} rows={2} value={item.description} /></label>
          <label className="field">Points<input inputMode="decimal" onChange={event => updateCriterion(index, 'max_score', event.target.value)} value={item.max_score} /></label>
          <button className="button button-secondary button-small" onClick={() => { setCriteria(current => current.filter((_, itemIndex) => itemIndex !== index)); markChanged(2) }} type="button">Remove criterion</button>
        </fieldset>)}
        <button className="button button-secondary" disabled={criteria.length >= 10} onClick={() => { setCriteria(current => [...current, { criterion_key: hasCorrectness(current) ? '' : 'correctness', label: hasCorrectness(current) ? '' : 'Correctness', description: '', max_score: '' }]); markChanged(2) }} type="button">+ Add criterion</button>
        <p className={`rubric-total${rubricTotal === 1000 ? ' is-valid' : ''}`}>Total: {(rubricTotal / 100).toFixed(2)} / 10.00 points</p>
      </div>}

      {!joinCode && step === 3 && <div className="review-summary">
        <div><span>Title</span><strong>{draft?.title}</strong></div>
        <div><span>Language</span><strong>{draft?.language === 'cpp' ? 'C++' : 'Python'}</strong></div>
        <div><span>Deadline</span><strong>{draft?.deadline_at ? formatDateTime(draft.deadline_at) : 'Not set'}</strong></div>
        <div><span>Test cases</span><strong>{testCases.length} configured</strong></div>
        <div><span>Rubric</span><strong>{criteria.length} criteria · {(rubricTotal / 100).toFixed(2)} points</strong></div>
        <p className="assignment-review-note">Opening locks assignment content and returns a join code once. Confirm the details before continuing.</p>
      </div>}

      </fieldset>
      {dirty && !busy && <p className="body-copy" role="status">Unsaved changes</p>}
      {!joinCode && <div className="form-actions wizard-actions">
        <button className="button button-secondary" disabled={busy || step === 0} onClick={() => setStep(current => current - 1)} type="button">Back</button>
        <div className="spacer" />
        <button className="button button-primary" disabled={busy || (step === 2 && !rubricIsValid)} onClick={saveCurrentStep} type="button">
          {busy ? 'Saving…' : step === 3 ? 'Open assignment' : step === 0 && !draft ? 'Save draft & continue' : 'Save & continue'}
        </button>
      </div>}
      {draft && !joinCode && <p className="local-only-note">Draft ID: {draft.id}</p>}
    </Panel>
  </>
}

function localDateTimeInput(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}
