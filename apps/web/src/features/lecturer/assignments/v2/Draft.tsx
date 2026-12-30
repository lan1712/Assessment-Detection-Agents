import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
import { Component, lazy, type ReactNode, Suspense, useEffect, useId, useRef, useState, type SetStateAction } from 'react'
import { Link, useNavigate } from 'react-router'
import type { V2Client } from '../../../../app/workspace.ts'
import type { Language } from '../../../../shared/api/v2/types.ts'
import { PageHeader } from '../../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../../shared/components/Panel.tsx'
import { RubricAllocation, StudentPreview, SupportNote } from './AuthorPanels.tsx'
import { plainStatement, statementHtml } from '../../../../shared/components/problem-editor/statement.ts'
import { useConfirmation } from '../../../../shared/components/Confirmation.tsx'
import { useLeaveWarning } from '../../../../shared/hooks/useLeaveWarning.ts'
import { blankDraft, draftStatement, revisionProgress, tabDraft, type Form } from './tabDraft.ts'
import { SetupSteps } from './SetupSteps.tsx'
import { RubricEditor } from '../../../../mocks/AssignmentGrading.tsx'
import { statement as sumStatement } from '../../../../../../../contracts/staging-samples.mjs'
import { draftBody, draftDetails, problemSupport, type Starter } from './model.ts'
import { useAction } from './requests.ts'
import { matchingRubricTemplate, rubricTemplates } from './rubricTemplates.ts'

const StarterEditor = lazy(() => import('./StarterEditor.tsx'))
const ProblemEditor = lazy(() => import('../../../../shared/components/problem-editor/ProblemEditor.tsx'))

// A failed editor chunk must not unmount the form or erase its tab draft.
class StatementBoundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

function PlainEditor({ statement, richHtml, onChange }: Pick<Form, 'statement' | 'richHtml'> & {
  onChange: (value: string) => void
}) {
  const { ui } = useLanguage()
  const formatted = richHtml !== undefined
  return <div className="field">
    <span role="alert">{ui(formatted
      ? 'Editor unavailable. Reload to keep formatting or convert to plain text to edit.'
      : 'Editor unavailable. You can continue in plain text.')}</span>
    <textarea aria-label={ui('Problem statement')} readOnly={formatted} maxLength={20000} rows={8}
      value={formatted ? plainStatement(richHtml) : statement} onChange={event => onChange(event.target.value)} />
  </div>
}

export function Draft({ api, userId }: { api: V2Client; userId: string }) {
  const { ui } = useLanguage()
  const navigate = useNavigate()
  const [store] = useState(() => tabDraft(userId))
  const [restored] = useState(store.read)
  const [form, setDraft] = useState(() => restored ?? blankDraft())
  const { title, statement, richHtml, rubric, options } = form
  const rubricTemplate = matchingRubricTemplate(rubric)
  const [preview, showPreview] = useState(false)
  const [failed, setFailed] = useState(false)
  const conversionErrorId = useId()
  const [tooLong, setTooLong] = useState(false)
  const [savedId, setSavedId] = useState('')
  const [generation, resetEditors] = useState(0)
  const mounted = useRef(false)
  const { busy, error, run, clear } = useAction()
  const step = form.rubricStep ? 1 : 0

  const errorRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'center' })
  }, [error])
  const enabled = options.filter(o => o.enabled)
  // Only edits start a new save intent. Moving between steps and F5 keep the key.
  function setForm(change: SetStateAction<Form>) {
    clear()
    setDraft(prev => {
      const next = typeof change === 'function' ? change(prev) : change
      return next === prev ? prev : { ...next, saveKey: undefined }
    })
  }
  function go(next: number) {
    if (step === next || busy) return
    void run(async () => {
      if (next === 1) {
        const input = draftStatement(form)
        draftDetails(title, input.statement, enabled, input.format)
      }
      setDraft({ ...form, rubricStep: next === 1 })
    })
  }
  const dirty = !savedId && JSON.stringify(form) !== JSON.stringify(blankDraft())
  const warning = failed ? 'Your draft could not be stored. Leave and lose your changes?'
    : 'Leave this assignment with unsaved changes?'
  const leaveDialog = useLeaveWarning(dirty ? warning : '', 'Logging out discards your assignment draft.', busy)
  const { ask, dialog } = useConfirmation(leaveDialog ? null : form)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => {
    if (dirty) setFailed(!store.save(form))
    else { store.clear(); setFailed(false) }
  }, [form, dirty, store])
  // Navigate only after the leave blocker has observed the confirmed save.
  useEffect(() => {
    if (savedId) navigate('/lecturer/assignments?revision=' + savedId, { replace: true })
  }, [savedId, navigate])
  function update(language: Language, change: Partial<Starter & { enabled: boolean }>) {
    setForm(prev => ({ ...prev, options: prev.options.map(o => o.language === language ? { ...o, ...change } : o) }))
  }
  function applyRubricTemplate(id: string) {
    const template = rubricTemplates.find(item => item.id === id)
    if (!template || template === rubricTemplate) return
    const apply = () => setForm(prev => ({ ...prev, rubric: template.rows.map(row => ({ ...row })) }))
    if (rubricTemplate) return apply()
    ask({ title: 'Replace criteria?', message: ui('Your edited criteria will be replaced by “') + ui(template.label) + '”.',
      action: 'Replace criteria', danger: true, accept: apply })
  }
  const fallback = <PlainEditor statement={statement} richHtml={richHtml}
    onChange={text => setForm({ ...form, statement: text })} />
  function updateStatement(html: string) {
    setTooLong(false)
    setForm(prev => {
      // Keep unformatted paragraphs compatible with the staging TEXT sample checks.
      if (prev.richHtml === undefined) {
        if (!html) return { ...prev, statement: '' }
        if (/^<p>[^<]*<\/p>$/.test(html)) {
          const plain = plainStatement(html)
          if (plain.length <= 20000 && statementHtml(plain, 'TEXT') === html)
            return { ...prev, statement: plain }
        }
      }
      return { ...prev, richHtml: html }
    })
  }
  return <>
    {leaveDialog ?? dialog}
    {preview && <StudentPreview title={title} {...draftStatement(form)} languages={enabled} close={() => showPreview(false)} />}
    <PageHeader title={ui('Create assignment')} action={<div className="author-buttons">
      {dirty && !failed && !form.saveKey && <span className="draft-status">{ui('Draft in this tab')}</span>}
      <Link className="text-link" to="/lecturer/assignments">{ui('All assignments')}</Link>
      <button type="button" className="button button-secondary" disabled={busy} onClick={() => showPreview(true)}>{ui('Student preview')}</button>
    </div>} />
    <SetupSteps step={step} limit={1} busy={busy} go={go} />
    <form onSubmit={event => {
      event.preventDefault()
      if (step === 0) return go(1)
      void run(async () => {
        const input = draftStatement(form)
        const body = draftBody(title, input.statement, enabled, rubric, input.format)
        const warning = ui('Saving locks the assignment details and rubric. Review and verify the tests before assigning to a class.')
        ask({
          title: 'Save and lock this revision?',
          message: problemSupport(body.statement) === 'draft'
            ? warning + ' ' + ui('Manual tests for this statement stay unverified. Mock generation and simulated submissions require supported samples.')
            : warning,
          action: 'Save revision',
          accept: () => void run(async () => {
            const key = form.saveKey ?? crypto.randomUUID()
            if (!form.saveKey) {
              const pending = { ...form, saveKey: key }
              store.save(pending)
              setDraft(pending)
            }
            const saved = await api.createRevision(body, key)
            if (mounted.current) {
              revisionProgress(userId, saved.revision_id).save({
                step: 2, ids: [],
              })
              setSavedId(saved.revision_id)
            }
          }),
        })
      })
    }}>
      <fieldset className="v2-author" disabled={busy || !!savedId}>
        {failed && <p role="alert" className="field-error">{ui('Draft recovery unavailable. Copy your work before leaving.')}</p>}
        {!failed && form === restored && <span role="status">{ui('Draft restored.')}</span>}
        {step === 0 ? <>
          <Panel title={ui('Assignment details')}
            action={<button type="button" className="text-link" onClick={() => {
              const apply = () => {
                setTooLong(false)
                setForm({ ...form, richHtml: undefined, statement: sumStatement, title: title.trim() ? title : 'Sum of two integers' })
              }
              if (!statement.trim() && !richHtml) return apply()
              ask({ title: 'Replace statement?', message: 'The sum sample will replace the current problem statement.',
                action: 'Replace statement', danger: true, accept: apply })
            }}>{ui('Use sum sample')}</button>}>
            <label className="field">{ui('Title')}<input required maxLength={160} value={title} onChange={e => setForm({ ...form, title: e.target.value })} /></label>
            <div className="author-statement">
              <span>{ui('Problem statement')}</span>
              <StatementBoundary fallback={fallback}>
                <Suspense fallback={<p role="status">{ui('Loading CKEditor…')}</p>}>
                  <ProblemEditor value={richHtml ?? statementHtml(statement, 'TEXT')} onChange={updateStatement} fallback={fallback} />
                </Suspense>
              </StatementBoundary>
            </div>
            {richHtml !== undefined && <>
              <div className="problem-tools draft-conversion">
                <button type="button" className="button button-secondary"
                  aria-describedby={tooLong ? conversionErrorId : undefined} onClick={() => {
                    const text = plainStatement(richHtml)
                    if (text.length > 20000) return setTooLong(true)
                    ask({ title: 'Convert to plain text?', message: 'This replaces the original text and removes formatting. Review the text before saving.',
                      action: 'Convert text', accept: () => setForm({ ...form, statement: text, richHtml: undefined }) })
                }}>{ui('Convert to plain text')}</button>
                <button type="button" className="text-link" onClick={() => {
                  ask({ title: 'Restore original text?', message: 'All edits made in the formatted version will be lost.',
                    action: 'Restore text', danger: true, accept: () => setForm({ ...form, richHtml: undefined }) })
                }}>{ui('Restore original text')}</button>
              </div>
              {tooLong && <p id={conversionErrorId} className="field-error" role="alert">
                {ui('Shorten the statement to 20,000 characters or fewer before converting.')}
              </p>}
            </>}
            {!!(richHtml ?? statement) && <SupportNote statement={richHtml ?? statement} />}
          </Panel>
          <Panel title={ui('Languages and starter code')} description={ui('Select code or place the cursor on a line, then allow editing. Green lines are editable. Adding or removing lines clears permissions.')}>
            <div className="author-buttons language-switches">{options.map(option => {
              const { language, enabled } = option
              const label = language === 'cpp' ? 'C++' : 'Python'
              return <label key={language}><input type="checkbox" checked={enabled}
                onChange={e => update(language, { enabled: e.target.checked })} /> {label}</label>
            })}</div>
            {!enabled.length && <p className="field-error" role="alert">{ui('Choose at least one language.')}</p>}
            <div className="v2-options">{enabled.map(option => <div key={option.language + generation}>
              <Suspense fallback={<p role="status">{ui('Loading editor...')}</p>}>
                <StarterEditor starter={option} busy={busy} onChange={change => update(option.language, change)} />
              </Suspense>
            </div>)}</div>
          </Panel>
        </> : <div className="author-rubric"><Panel title={ui('Rubric')} description={ui('Up to 12 criteria, totaling 10 points.')}>
          <div className="field">
            <label htmlFor="rubric-template">{ui('Rubric template')}</label>
            <select id="rubric-template" value={rubricTemplate?.id ?? ''} onChange={event => applyRubricTemplate(event.target.value)}>
              <option value="" disabled>{ui('Custom rubric')}</option>
              {rubricTemplates.map(template => <option key={template.id} value={template.id}>{ui(template.label)}</option>)}
            </select>
          </div>
          <RubricEditor rows={rubric} maxRows={12} onChange={rubric => setForm({ ...form, rubric })} />
        </Panel><RubricAllocation rows={rubric} /></div>}
        {error && <p ref={errorRef} role="alert" className="field-error">{ui(error)}</p>}
        {form.saveKey && !busy && !savedId && <p role="status">{ui('Save not confirmed. Check All assignments before editing.')}</p>}
        {step === 1 && <p className="setup-note" role="status">
          {ui('Saving locks the assignment details and rubric. Review and verify the tests before assigning to a class.')}
        </p>}
        <div className="setup-actions">
          {dirty && step === 0 && <button type="button" className="text-link" onClick={() => ask({
            title: 'Discard draft?', message: 'This clears the statement, starter code and rubric from this tab.',
            action: 'Discard draft', danger: true, accept: () => {
              setForm(blankDraft())
              setTooLong(false)
              resetEditors(n => n + 1)
            },
          })}>{ui('Discard draft')}</button>}
          {step === 1 && <button type="button" className="button button-secondary" onClick={() => go(0)}>{ui('Back')}</button>}
          <button type="submit" className="button button-primary">
            {step === 0 ? ui('Next: Rubric') : busy ? ui('Saving…') : ui('Save & continue')}
          </button>
        </div>
      </fieldset>
    </form>
  </>
}
