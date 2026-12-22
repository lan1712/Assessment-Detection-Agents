import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import type { V2Client } from '../../../../app/workspace.ts'
import { languages, type Language } from '../../../../shared/api/v2/types.ts'
import { PageHeader } from '../../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../../shared/components/Panel.tsx'
import { initialAuthoring } from '../../../../mocks/authoring.ts'
import { RubricEditor } from '../../../../mocks/AssignmentGrading.tsx'
import { statement as sumStatement } from '../../../../../../../contracts/staging-samples.mjs'
import { draftBody, type Starter } from './model.ts'
import { useAction } from './requests.ts'

export function Draft({ api }: { api: V2Client }) {
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [statement, setStatement] = useState('')
  const [rubric, setRubric] = useState(() => initialAuthoring().rubric)
  const [options, setOptions] = useState(() => languages.map(language => ({
    language, enabled: true, template: '', ranges: '',
  })))
  function update(language: Language, change: Partial<Starter & { enabled: boolean }>) {
    setOptions(rows => rows.map(row => row.language === language ? { ...row, ...change } : row))
  }
  const { busy, error, run } = useAction()
  return <>
    <PageHeader eyebrow="Lecturer workspace" title="Create assignment"
      description="Save a draft, verify its tests, then assign it to a class."
      action={<Link className="text-link" to="/lecturer/assignments">All assignments</Link>} />
    <form onSubmit={event => {
      event.preventDefault()
      void run(async () => {
        const body = draftBody(title, statement, options.filter(o => o.enabled), rubric)
        const saved = await api.createRevision(body, crypto.randomUUID())
        navigate('/lecturer/assignments?revision=' + saved.revision_id, { replace: true })
      })
    }}>
      <fieldset className="v2-author" disabled={busy}>
        <Panel title="Problem statement" description="Plain text only. The staging simulator can deliver only the sum problem."
          action={<button type="button" className="button button-secondary" onClick={() => {
            if (statement.trim() && !window.confirm('Replace the current statement with the sum sample?')) return
            setStatement(sumStatement)
            if (!title.trim()) setTitle('Sum of two integers')
          }}>Use sum sample</button>}>
          <label className="field">Title<input required maxLength={160} value={title} onChange={e => setTitle(e.target.value)} /></label>
          <label className="field">Statement<textarea required rows={5} maxLength={20000} value={statement}
            onChange={e => setStatement(e.target.value)} /></label>
        </Panel>
        <Panel title="Languages and starter code" description="Leave the template empty for free editing. Staging accepts only supported sample submissions.">
          <div className="v2-options">{options.map(option => {
            const { language, enabled, template, ranges } = option
            const label = language === 'cpp' ? 'C++' : 'Python'
            return <div key={language}>
              <label><input type="checkbox" checked={enabled} onChange={e => update(language, { enabled: e.target.checked })} /> {label}</label>
              {enabled && <>
                <label className="field">{label} template<textarea rows={5} spellCheck={false} maxLength={20000} value={template}
                  onChange={e => update(language, { template: e.target.value })} /></label>
                {template && <label className="field">{label} editable lines<input required placeholder="2-4, 7" value={ranges}
                  onChange={e => update(language, { ranges: e.target.value })} /></label>}
              </>}
            </div>
          })}</div>
        </Panel>
        <Panel title="Rubric" description="Up to 12 criteria, totaling 10 points.">
          <RubricEditor rows={rubric} onChange={setRubric} />
        </Panel>
        {error && <p role="alert" className="field-error">{error}</p>}
        <button className="button button-primary">{busy ? 'Saving…' : 'Save draft'}</button>
      </fieldset>
    </form>
  </>
}
