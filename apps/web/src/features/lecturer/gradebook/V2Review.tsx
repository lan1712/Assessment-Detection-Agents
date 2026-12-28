import { useCallback, useEffect, useRef, useState } from 'react'
import type { V2Client } from '../../../app/workspace.ts'
import type { GradebookRow, LineRange, Review, Source } from '../../../shared/api/v2/types.ts'
import { ApiError } from '../../../shared/api/errors.ts'
import { Panel } from '../../../shared/components/Panel.tsx'
import { ClassModal } from '../../classes/ClassModal.tsx'
import { MatchedCodeViewer } from '../submissions/components/MatchedCodeViewer.tsx'
import { validRange } from '../similarity.ts'
import type { GradebookGuard } from './useGradebook.ts'
import { useAction, useList } from '../assignments/v2/requests.ts'
import { InputError } from '../assignments/v2/model.ts'
import './review.css'
import { publicationLabel, statusLabel } from './grading.ts'
import { canHold, comparison, lineCount, publishBlock, reviewBody, revokeBody, type Draft, type ReviewReceipt } from './reviewModel.ts'

type Props = {
  api: V2Client; delivery: string; row: GradebookRow; rows: GradebookRow[]
  beginDecision: (submission: string) => (receipt?: ReviewReceipt) => void
  guard?: GradebookGuard & { confirming: (open: boolean) => void }
}

function Code({ row, source, ranges, peer = false }: {
  row: GradebookRow; source: Source; ranges: LineRange[]; peer?: boolean
}) {
  return <MatchedCodeViewer title={(peer ? 'Compared with ' : 'Source · ') + row.student_code}
    codeId={peer ? 'peer-code' : 'matched-code'}
    detail={{ filename: row.student_code, source: source.source_code, language: source.language }}
    ranges={ranges.map(r => ({ start_line: r.from_line, end_line: r.to_line, reason: 'Similarity match' }))} />
}

export function V2Review({ api, delivery, row, rows, beginDecision, guard }: Props) {
  const sid = row.submission_id
  const high = row.risk === 'high' || row.status === 'MEET_LECTURER'
  const source = useList(useCallback((signal: AbortSignal) => api.source(delivery, sid, signal), [api, delivery, sid]))
  const scan = useList(useCallback((signal: AbortSignal) => api.pairs(delivery, sid, signal), [api, delivery, sid]))
  const viva = useList(useCallback((signal: AbortSignal) => high ? api.viva(delivery, sid, signal)
    : Promise.resolve([]), [api, delivery, sid, high]))
  const [index, select] = useState(-1)
  const pairs = scan.value?.pairs ?? []
  const matches = pairs.map(pair => comparison(row, pair, rows))
  const match = matches[index]
  const peerId = match?.peer.submission_id
  const peer = useList(useCallback(async (signal: AbortSignal) =>
    peerId ? { id: peerId, source: await api.source(delivery, peerId, signal) } : undefined, [api, delivery, peerId]))
  const other = peer.value?.id === peerId ? peer.value?.source : undefined
  const [draft, change] = useState<Draft>({ adjust: row.status === 'PUBLISHED', score: String((row.status === 'PUBLISHED' ? row.final_score : row.proposed_score) ?? ''),
    confirmed: false, feedback: '', reason: '' })
  const published = row.status === 'PUBLISHED'
  const evidence = { rows, source: source.value, scan: scan.value, viva: viva.value }
  const invalidPeer = match && (!other || other.language !== row.language ||
    !match.other.every(range => validRange(range, lineCount(other))))
  const blocked = publishBlock(row, evidence, draft.confirmed, published) ||
    (pairs.length && !match ? 'Select a comparison to check its source.'
      : invalidPeer ? 'Check the comparison source and line references.' : '')

  return <>
    <Panel title={'Review · ' + row.student_code} description={statusLabel[row.status] + ' · Simulated risk: ' + (row.risk ?? 'Not assessed')}>
      <p>Simulated proposal: <strong>{row.proposed_score ?? '—'}</strong> · Published score: <strong>{published ? row.final_score ?? '—' : '—'}</strong></p>
      {published && <span className="table-subtext">{publicationLabel(row)}</span>}
    </Panel>
    <Panel title="Similarity" description="Percentages and highlighted lines are simulated. They do not establish misconduct.">
      {scan.error ? <p role="alert">Similarity unavailable. Refresh the gradebook.</p>
        : !scan.value ? <p role="status">Checking similarity…</p>
        : scan.value.availability === 'UNAVAILABLE' ? <p>{scan.value.reason === 'NO_PEER'
          ? 'No other submission in this language.' : 'Similarity provider failed.'}</p>
        : scan.value.availability === 'WAITING' ? <p>Waiting for the scan.</p>
        : scan.value.availability === 'PARTIAL' ? <p>Partial scan. Some comparisons are missing.</p>
        : !pairs.length ? <p>No comparison pairs returned.</p> : null}
      {!!pairs.length && <label className="field">Compare with
        <select aria-label="Compare with" value={index} onChange={e => select(Number(e.target.value))}>
          <option value={-1} disabled>Select a comparison</option>
          {matches.map((item, i) => <option key={i} value={i}>
            {item ? item.peer.student_code + ' · ' + pairs[i].percent + '%' : 'Invalid comparison'}
          </option>)}
        </select>
      </label>}
      {match && <p>{row.student_code} ↔ {match.peer.student_code} · {pairs[index].percent}% similarity</p>}
    </Panel>
    <div className="v2-options v2-comparison">
      {source.value && source.value.language === row.language
        ? <Code row={row} source={source.value} ranges={match?.own ?? []} />
        : <p role="status">{source.error || source.value ? 'Source unavailable.' : 'Loading source…'}</p>}
      {match && (other && !invalidPeer ? <Code row={match.peer} source={other} ranges={match.other} peer />
        : <p role="status">{peer.error || other ? 'Comparison evidence unavailable.' : 'Loading comparison…'}</p>)}
    </div>
    <Panel title="Viva questions" description="Lecturer only · Sample questions and expected answers for the oral review.">
      {!high ? <p>{row.risk || row.reason === 'NO_PEER' ? 'Viva is not required.' : 'Waiting for risk assessment.'}</p>
        : viva.error ? <p role="alert">Viva evidence is incomplete or unavailable. Refresh the gradebook.</p>
        : !viva.value ? <p role="status">Loading questions…</p>
        : viva.value.map((q, i) => <div key={i} className="v2-question">
          <div><strong>{i + 1}. {q.question}</strong>
            <p>Expected answer: {q.expected_answer}</p>
            <p>Source lines: {q.evidence_lines.map(r => r.from_line === r.to_line ? r.from_line : r.from_line + '–' + r.to_line).join(', ')}</p>
          </div>
        </div>)}
    </Panel>
    <Decision key={sid} api={api} guard={guard} delivery={delivery} row={row} beginDecision={beginDecision}
      draft={draft} change={change} blocked={blocked} high={high} />
  </>
}

type DecisionProps = Omit<Props, 'rows'> & {
  draft: Draft; change: (next: Draft) => void; blocked: string; high: boolean
}

// Staging returns PENDING_REVIEW after a revoke without a history flag.
// Remember only IDs for this API session; never infer prior decisions from a revision number.
const revoked = new WeakMap<V2Client, Set<string>>()

type Intent = 'hold' | 'publish' | 'revoke' | 'regrade'
type Confirmation = { intent: Intent; body?: Review; title: string; message: string; submit: string }

function Decision({ api, delivery, row, beginDecision, draft, change, blocked, high, guard }: DecisionProps) {
  const action = useAction()
  const [writing, setWriting] = useState(false)
  const warning = guard?.warning
  const locked = writing || !guard || !!warning
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const published = row.status === 'PUBLISHED'
  const [mode, setMode] = useState<'view' | 'adjust' | 'revoke'>('view')
  const revoking = published && mode === 'revoke'
  const [confirmation, show] = useState<Confirmation>()
  function setConfirmation(next?: Confirmation) {
    guard?.confirming(!!next)
    show(next)
  }
  // A refreshed roster can invalidate a comparison without changing this row.
  const invalidPublication = confirmation?.intent === 'publish' && !!blocked
  useEffect(() => {
    if (invalidPublication && !writing) {
      show(undefined)
      guard?.confirming(false)
    }
  }, [invalidPublication, writing, guard])
  const holdAllowed = canHold(row, revoked.get(api)?.has(row.submission_id))
  const regradeAllowed = row.can_regrade && row.status === 'PENDING_REVIEW' && !row.held
  const editable = published ? mode === 'adjust' : !row.held && ['PENDING_REVIEW', 'MEET_LECTURER'].includes(row.status) && row.proposed_score !== undefined
  const update = (patch: Partial<Draft>) => { action.clear(); change({ ...draft, ...patch }) }

  function choose(next: typeof mode) {
    setMode(next)
    update({ confirmed: false, score: String(row.final_score ?? ''), reason: '', feedback: '', adjust: true })
  }

  async function prepare(intent: Intent) {
    if (guard?.blocked || !guard?.canWrite()) return
    if (intent === 'regrade') {
      if (!locked && regradeAllowed) setConfirmation({
        intent, title: 'Regrade submission?', submit: 'Confirm regrade',
        message: 'Regrade ' + row.student_code + '? The score will stay unpublished until review.',
      })
      return
    }
    if (locked || (intent === 'hold' && !holdAllowed) || (intent === 'publish' && (blocked || !editable)) ||
        (intent === 'revoke' && !revoking)) return
    let body: Review | undefined
    if (intent !== 'hold') {
      try { body = intent === 'revoke' ? revokeBody(row, draft.reason) : reviewBody(row, draft) }
      catch (error) { throw new InputError(error instanceof Error ? error.message : 'Check the score.') }
    }
    const label = revoking ? 'Revoke the published score for '
      : body ? (published ? 'Change ' + (row.final_score ?? 'the published score') + ' to ' : 'Publish ') +
        (body.final_score ?? row.proposed_score) + '/10 for '
      : row.held ? 'Release the hold for ' : 'Hold the score for '
    const warning = revoking ? ' The student will no longer see the score or feedback.'
      : published && !draft.feedback.trim() ? ' This will remove any previous lecturer feedback.'
      : row.held && row.risk === 'low' ? ' Eligible scores may publish automatically at or after the deadline.' : ''
    setConfirmation({
      intent, body, message: label + row.student_code + '?' + warning,
      title: revoking ? 'Revoke score?' : body ? (published ? 'Publish correction?' : 'Publish score?')
        : row.held ? 'Release hold?' : 'Hold score?',
      submit: revoking ? 'Revoke now' : body ? 'Confirm publication' : row.held ? 'Confirm release' : 'Confirm hold',
    })
  }

  async function write({ intent, body }: Confirmation) {
    if (!guard || locked || guard.blocked || !guard.canWrite() || (intent === 'publish' && (blocked || !editable)) || (intent === 'hold' && !holdAllowed) ||
        (intent === 'regrade' && !regradeAllowed) || (intent === 'revoke' && !revoking)) return
    guard.confirming(false)
    const finish = beginDecision(row.submission_id)
    setWriting(true)
    try {
      const key = crypto.randomUUID()
      const target = { submission_id: row.submission_id, student_id: row.student_id }
      let receipt: ReviewReceipt
      if (intent === 'regrade') {
        const result = await api.regrade(delivery, row.submission_id, row.revision, key)
        if (result?.status !== 'PENDING_REVIEW' || !Number.isInteger(result.revision) || result.revision <= row.revision) throw new Error()
        receipt = { ...target, action: 'regrade', revision: result.revision }
      } else if (body) {
        const result = await api.publish(delivery, row.submission_id, body, key, row.proposed_score)
        // The Worker stores the submitted revision on the decision. The next
        // gradebook revision is one higher for both publication and revocation.
        const revision = body.revision + 1
        if (body.decision === 'REVOKE') {
          if (result.status !== 'REVOKED') throw new Error()
          const ids = revoked.get(api) ?? new Set<string>()
          ids.add(row.submission_id)
          revoked.set(api, ids)
          receipt = { ...target, action: 'revoke', revision }
        } else {
          if (result.status !== 'PUBLISHED') throw new Error()
          revoked.get(api)?.delete(row.submission_id)
          receipt = { ...target, action: published ? 'correct' : 'publish', revision,
            score: result.final_score, method: body.decision }
        }
      } else {
        const result = await api.hold(delivery, row.submission_id, { revision: row.revision, hold: !row.held }, key)
        if (result.held === row.held || result.revision <= row.revision) throw new Error()
        receipt = { ...target, action: result.held ? 'hold' : 'release', revision: result.revision }
      }
      finish(receipt)
    } catch (error) {
      finish()
      guard.fail(error instanceof ApiError && error.status === 409
        ? 'Review blocked or changed. Refresh the gradebook and check the evidence.'
        : 'Decision not confirmed. Refresh the gradebook before trying again.')
    } finally {
      if (mounted.current) setConfirmation(undefined)
    }
  }

  return <Panel title={published ? 'Published score' : 'Confirm score'} description="Only a published score and student feedback are shared with the student.">
    <fieldset className="v2-author" disabled={action.busy || locked}>
      {published && mode === 'view' && <>
        <p>This score is already published.</p>
        <div className="v2-actions">
          <button className="button button-secondary" onClick={() => choose('adjust')}>Edit published score</button>
          <button className="button button-secondary" onClick={() => choose('revoke')}>Revoke score</button>
        </div>
      </>}
      {revoking && <>
        <p>The student will no longer see this score or its feedback. You can review and publish again.</p>
        <label className="field">Private reason for revocation<textarea maxLength={1500} value={draft.reason}
          onChange={e => update({ reason: e.target.value })} /></label>
      </>}
      {editable && <>
        {high && <label><input type="checkbox" checked={draft.confirmed}
          onChange={e => update({ confirmed: e.target.checked })} /> I completed the oral Viva with this student</label>}
        {!published && <label className="field">Decision<select aria-label="Decision" value={draft.adjust ? 'ADJUST' : 'KEEP'}
          onChange={e => update({ adjust: e.target.value === 'ADJUST' })}>
          <option value="KEEP">Keep proposed score</option><option value="ADJUST">Adjust score</option>
        </select></label>}
        {draft.adjust && <>
          <label className="field">Final score (0–10)<input inputMode="decimal" value={draft.score}
            onChange={e => update({ score: e.target.value })} /></label>
          <label className="field">Private reason (lecturer only)<textarea maxLength={1500} value={draft.reason}
            onChange={e => update({ reason: e.target.value })} /></label>
        </>}
        {published && <p>New feedback replaces the previous comment. Leave blank to remove it.</p>}
        <label className="field">Feedback for student (optional)<textarea maxLength={1500} value={draft.feedback}
          onChange={e => update({ feedback: e.target.value })} /></label>
      </>}
      {blocked && !revoking && (!published || editable) && <p role="status">{blocked}</p>}
      <div className="v2-actions">
        {regradeAllowed && <button className="button button-secondary" disabled={!!guard?.blocked} onClick={() => action.run(() => prepare('regrade'))}>
          Regrade submission
        </button>}
        {holdAllowed && <button className="button button-secondary" disabled={!!guard?.blocked} onClick={() => action.run(() => prepare('hold'))}>
          {row.held ? 'Release hold' : 'Hold score'}
        </button>}
        {(!published || editable) && <button className="button button-primary" disabled={!!guard?.blocked || !!blocked || !editable}
          onClick={() => action.run(() => prepare('publish'))}>{published ? 'Publish correction' : 'Publish score'}</button>}
        {revoking && <button className="button button-danger" disabled={!!guard?.blocked || !draft.reason.trim()}
          onClick={() => action.run(() => prepare('revoke'))}>Confirm revocation</button>}
        {published && mode !== 'view' && <button className="button button-secondary" onClick={() => choose('view')}>Cancel</button>}
      </div>
    </fieldset>
    {!confirmation && guard?.blocked && <p role="status">{guard.blocked}</p>}
    {confirmation && !warning && <ClassModal title={confirmation.title} busy={writing} close={() => setConfirmation(undefined)}>
      <div className="grade-confirm">
        <p className="class-info">{confirmation.message}</p>
        {guard?.blocked && !writing && <p role="status">{guard.blocked}</p>}
        <div className="class-dialog-actions">
          <button type="button" data-initial className="button button-secondary" disabled={locked}
            onClick={() => setConfirmation(undefined)}>Cancel</button>
          <button type="button" className={'button ' + (confirmation.intent === 'revoke' ? 'class-danger' : 'button-primary')}
            disabled={locked || invalidPublication || !!guard?.blocked} onClick={() => action.run(() => write(confirmation))}>
            {locked ? 'Saving…' : confirmation.submit}
          </button>
        </div>
      </div>
    </ClassModal>}
    {(warning || action.error) && <p role="alert" className="field-error">{warning || action.error}</p>}
  </Panel>
}
