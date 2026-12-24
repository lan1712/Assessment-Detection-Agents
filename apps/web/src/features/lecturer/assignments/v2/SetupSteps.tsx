import { useEffect, useRef } from 'react'
import { Panel } from '../../../../shared/components/Panel.tsx'
import { totalPoints } from '../../../../mocks/authoring.ts'
import type { Form } from './tabDraft.ts'

const labels = ['Assignment details', 'Rubric', 'Test cases', 'Review']

export function SetupSteps({ step, limit, busy, go }: {
  step: number; limit: number; busy: boolean; go: (step: number) => void
}) {
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    nav.current?.scrollIntoView({ block: 'nearest' })
  }, [step])
  return <nav ref={nav} className="stepper setup-steps" aria-label="Assignment setup steps">
    {labels.map((label, i) => <button key={label} type="button" disabled={busy || i > limit}
      className={'step-item' + (i === step ? ' is-current' : i < step ? ' is-complete' : '')}
      aria-current={i === step ? 'step' : undefined} onClick={() => go(i)}>
      <span aria-hidden="true">{i < step ? '✓' : i + 1}</span>{label}
    </button>)}
  </nav>
}

export function SavedDetails({ form, step }: { form?: Form; step: number }) {
  if (!form) return <Panel title="Saved revision">
    <p>The server does not return the statement, starter code or rubric yet. Open the original tab if it still has a copy.</p>
  </Panel>
  return <>
    <p className="setup-note">Read-only copy from this tab. The saved statement and rubric cannot be edited here.</p>
    {step !== 1 && <Panel title="Assignment details" className="setup-summary">
      <h3>{form.title.trim()}</h3>
      <p className="setup-statement">{form.statement.trim()}</p>
      <div className="v2-options">{form.options.filter(o => o.enabled).map(option =>
        <div key={option.language}>
          <h3>{option.language === 'cpp' ? 'C++' : 'Python'}</h3>
          {option.template ? <>
            <p>Editable lines: {option.ranges.trim() || 'None specified'}</p>
            <pre>{option.template}</pre>
          </> : <p>No starter code. Students can write freely.</p>}
        </div>)}</div>
    </Panel>}
    {step !== 0 && <Panel title="Rubric" className="setup-summary">
      {form.rubric.map((r, i) => <div className="setup-criterion" key={i}>
        <div><strong>{r.key}</strong><p>{r.description}</p></div>
        <strong>{r.points} {Number(r.points) === 1 ? 'point' : 'points'}</strong>
      </div>)}
      <div className="setup-criterion"><strong>Total</strong><strong>{totalPoints(form.rubric) / 100} / 10</strong></div>
    </Panel>}
  </>
}
