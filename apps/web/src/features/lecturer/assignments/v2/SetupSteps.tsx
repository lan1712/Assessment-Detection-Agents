import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
import { ProblemViewer } from '../../../../shared/components/problem-editor/ProblemViewer.tsx'
import { useEffect, useRef } from 'react'
import { Panel } from '../../../../shared/components/Panel.tsx'
import { totalPoints } from '../../../../mocks/authoring.ts'
import { formatRanges } from '../../../../mocks/editorModel.ts'
import type { RevisionDetail } from '../../../../shared/api/v2/types.ts'

const labels = ['Assignment details', 'Rubric', 'Test cases', 'Review']

export function SetupSteps({ step, limit, busy, go }: {
  step: number; limit: number; busy: boolean; go: (step: number) => void
}) {
  const { ui } = useLanguage()
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    nav.current?.scrollIntoView({ block: 'nearest' })
  }, [step])
  return <nav ref={nav} className="stepper setup-steps" aria-label={ui('Assignment setup steps')}>
    {labels.map((label, i) => <button key={label} type="button" disabled={busy || i > limit}
      className={'step-item' + (i === step ? ' is-current' : i < step ? ' is-complete' : '')}
      aria-current={i === step ? 'step' : undefined} onClick={() => go(i)}>
      <span aria-hidden="true">{i < step ? '✓' : i + 1}</span>{ui(label)}
    </button>)}
  </nav>
}

export function SavedDetails({ revision, step }: { revision: RevisionDetail; step: number }) {
  const { ui } = useLanguage()
  const rubric = revision.rubric.map(r => ({ key: r.key, description: r.description, points: String(r.max_score) }))
  return <>
    <p className="setup-note">{ui('Read-only revision')}</p>
    {step !== 1 && <Panel title={ui('Assignment details')} className="setup-summary">
      <h3>{revision.title}</h3>
      <ProblemViewer value={revision.statement} format={revision.format} />
      <div className="v2-options">{revision.languages.map(option =>
        <div key={option.language}>
          <h3>{option.language === 'cpp' ? 'C++' : 'Python'}</h3>
          {option.template ? <>
            <p>{ui('Editable lines:')} {formatRanges(option.editable_lines) || ui('None')}</p>
            <pre>{option.template}</pre>
          </> : <p>{ui('No starter code. Students can write freely.')}</p>}
        </div>)}</div>
    </Panel>}
    {step !== 0 && <Panel title={ui('Rubric')} className="setup-summary">
      {rubric.map((r, i) => <div className="setup-criterion" key={i}>
        <div><strong>{r.key}</strong><p>{r.description}</p></div>
        <strong>{r.points} {ui(Number(r.points) === 1 ? 'point' : 'points')}</strong>
      </div>)}
      <div className="setup-criterion"><strong>{ui('Total')}</strong><strong>{totalPoints(rubric) / 100} / 10</strong></div>
    </Panel>}
  </>
}
