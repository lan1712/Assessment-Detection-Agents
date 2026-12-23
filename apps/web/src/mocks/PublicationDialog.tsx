import { useEffect, useRef, useState, type FormEvent } from 'react'
import { formatDateTime, formatScore } from '../shared/display.ts'
import { readSchedule } from './deliveries.ts'
import { riskLabels, reviewLabel, type Grade } from './gradebook.ts'
import { GradePair } from './PairComparison.tsx'
import { labels } from './languages.ts'
import { scenarios, type Action } from './publication.ts'
import { updateReceipt } from './publicationStore.ts'
import { readDemo, saveShared, withStoreLock } from './sharedStore.ts'

type Props = { row: Grade; owner: string; close: () => void; saved: (message: string) => void }

function MockViva() {
  return <>
    <legend>Mock Viva · Lecturer only</legend>
    <ol>
      <li><strong>Line 2</strong> · How does the negative input affect the sum?
        <p>Expected answer: Adding −3 reduces 5 by 3, so total is 2.</p></li>
      <li><strong>Line 3</strong> · What would be printed if b were 3 instead?
        <p>Expected answer: 0. The two values cancel out before the result is printed.</p></li>
    </ol>
  </>
}

export function PublicationDialog({ row, owner, close, saved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const a = row.assessment
  const published = row.status === 'PUBLISHED'
  const [decision, setDecision] = useState(!a ? 'ASSESS' : a.held ? 'RELEASE' : published ? 'ADJUST' : 'KEEP')
  const [scenario, setScenario] = useState<typeof scenarios[number]>('medium')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [verified, setVerified] = useState(false)
  const publishing = decision === 'KEEP' || decision === 'ADJUST'
  const needsViva = publishing && a?.scenario === 'high'
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const reason = String(fields.get('reason') ?? '')
    const feedback = String(fields.get('feedback') ?? '')
    const viva = fields.has('viva')
    const score = Number(fields.get('score') || NaN)
    let action: Action | { type: 'SIMULATE_DEADLINE'; deadline: string }
    switch (decision) {
      case 'ASSESS': action = { type: decision, scenario, score }; break
      case 'REVOKE': action = { type: decision, reason }; break
      case 'ADJUST': action = { type: decision, score, reason, feedback, viva }; break
      case 'KEEP': action = { type: decision, feedback, viva }; break
      case 'HOLD': case 'RELEASE': action = { type: decision }; break
      case 'SIMULATE_DEADLINE': if (!row.deadline) return
        action = { type: decision, deadline: row.deadline }; break
      default: return
    }
    setBusy(true)
    try {
      await withStoreLock(() => {
        const demo = readDemo()
        updateReceipt(readSchedule(demo.items), demo.receipts, owner, row.delivery, row.student_code,
          a?.revision ?? 0, action)
        saveShared(demo)
      })
      const outcome = decision === 'ASSESS' ? 'Mock assessment saved' : decision === 'REVOKE' ? 'Publication revoked'
        : decision === 'HOLD' ? 'Result held' : decision === 'RELEASE' ? 'Hold released' : 'Result published'
      saved(outcome + ' for ' + row.student_code + ' · ' + row.title)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Cannot save the decision.')
      setBusy(false)
    }
  }

  return <dialog ref={dialog} className="publication-dialog" aria-labelledby="publish-title"
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <form onSubmit={submit}>
      <header><p className="eyebrow">Mock review · {row.student_code}</p>
        <h2 id="publish-title">{row.title}</h2>
        <p>{row.className} · {labels[row.language]}{row.deadline && ' · Due ' + formatDateTime(row.deadline)}</p>
      </header>
      {!a ? <>
        <p>Choose synthetic evidence for this receipt. No code runs and no AI is called.</p>
        <label className="field">Mock assessment
          <select name="scenario" value={scenario} onChange={e => setScenario(scenarios[e.target.selectedIndex])}>
            {scenarios.map(s => <option value={s} key={s}>{s === 'NO_PEER' ? riskLabels.NO_PEER :
              s === 'high' ? 'High · Viva required' : s === 'medium' ? 'Medium · manual review' : 'Low · eligible with a deadline'}</option>)}
          </select>
        </label>
      </> : <>
        <p>Proposed <strong>{formatScore(a.proposed)} / 10</strong> · {a.scenario === 'NO_PEER' ? riskLabels.NO_PEER : a.scenario + ' risk'}
          {' · '}{reviewLabel(row)}
          {published && <> <strong>{formatScore(a.score)} / 10</strong></>}</p>
        <label className="field">Decision
          <select name="decision" value={decision} onChange={e => { setDecision(e.target.value); setVerified(false); setError('') }}>
            {a.held ? <option value="RELEASE">Release hold</option> : <>
              {!published && <option value="KEEP">Keep proposed score and publish</option>}
              <option value="ADJUST">Adjust score and publish</option>
              {!a.method && <option value="HOLD">Hold publication</option>}
              {published && <option value="REVOKE">Revoke publication</option>}
              {row.status === 'WAITING_DEADLINE' && <option value="SIMULATE_DEADLINE">Simulate Worker at deadline</option>}
            </>}
          </select>
        </label>
      </>}
      {(decision === 'ASSESS' || decision === 'ADJUST') && <label className="field">
        {a ? 'Final score' : 'Proposed score'} (0–10)
        <input required type="number" name="score" min="0" max="10" step="0.01" defaultValue={a?.score ?? a?.proposed ?? 8} />
      </label>}
      {a && a.scenario !== 'NO_PEER' && <GradePair name={row.student_code} language={row.language} risk={a.scenario} />}
      {a?.scenario === 'high' && <fieldset>
        <MockViva />
        {publishing && <label><input type="checkbox" name="viva" required checked={verified}
          onChange={e => setVerified(e.target.checked)} /> I completed the in-person Viva.</label>}
      </fieldset>}
      {publishing && <label className="field">Feedback visible to student
        <textarea name="feedback" maxLength={2000} rows={2} defaultValue={a?.feedback} /></label>}
      {(decision === 'REVOKE' || decision === 'ADJUST') && <label className="field">Private reason (required, not saved in Mock)
        <textarea name="reason" required maxLength={1000} rows={2} /></label>}
      {decision === 'SIMULATE_DEADLINE' && <p>Simulate a Worker check at the deadline for this submission only. The class schedule stays unchanged.</p>}
      {decision === 'REVOKE' && <p>The student will lose access to this score and feedback. Only manual republication is allowed.</p>}
      {error && <p role="alert" className="field-error">{error}</p>}
      <div className="form-actions">
        <button type="button" className="button button-secondary" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" className="button button-primary" disabled={busy || (needsViva && !verified)}>
          {decision === 'ASSESS' ? 'Save mock assessment' : publishing ? 'Publish score' :
            decision === 'SIMULATE_DEADLINE' ? 'Run mock Worker' : decision === 'REVOKE' ? 'Revoke score' :
            decision === 'HOLD' ? 'Hold score' : 'Release hold'}
        </button>
      </div>
    </form>
  </dialog>
}
