import { useCallback, useEffect, useRef, useState } from 'react'
import type { V2Client } from '../../../app/workspace.ts'
import type { GradebookRow, LineRange, Source } from '../../../shared/api/v2/types.ts'
import { ApiError } from '../../../shared/api/errors.ts'
import { Panel } from '../../../shared/components/Panel.tsx'
import { MatchedCodeViewer } from '../submissions/components/MatchedCodeViewer.tsx'
import { validRange } from '../similarity.ts'
import { useAction, useList } from '../assignments/v2/requests.ts'
import { InputError } from '../assignments/v2/model.ts'
import './review.css'
import { statusLabel } from './grading.ts'
import { canHold, comparison, lineCount, publishBlock, reviewBody, type Draft } from './reviewModel.ts'

type Props = {
  api: V2Client; delivery: string; row: GradebookRow; rows: GradebookRow[]
  refresh: (message: string) => void
}

function Code({ row, source, ranges, peer = false }: {
  row: GradebookRow; source: Source; ranges: LineRange[]; peer?: boolean
}) {
  return <MatchedCodeViewer title={(peer ? 'Compared with ' : 'Source · ') + row.student_code}
    codeId={peer ? 'peer-code' : 'matched-code'}
    detail={{ filename: row.student_code, source: source.source_code, language: source.language }}
    ranges={ranges.map(r => ({ start_line: r.from_line, end_line: r.to_line, reason: 'Similarity match' }))} />
}

export function V2Review({ api, delivery, row, rows, refresh }: Props) {
  const sid = row.submission_id
  const high = row.risk === 'high' || row.status === 'MEET_LECTURER'
  const source = useList(useCallback((signal: AbortSignal) => api.source(delivery, sid, signal), [api, delivery, sid]))
  const scan = useList(useCallback((signal: AbortSignal) => api.pairs(delivery, sid, signal), [api, delivery, sid]))
  const viva = useList(useCallback((signal: AbortSignal) => high ? api.viva(delivery, sid, signal)
    : Promise.resolve([]), [api, delivery, sid, high]))
  const [index, select] = useState(0)
  const pairs = scan.value?.pairs ?? []
  const matches = pairs.map(pair => comparison(row, pair, rows))
  const match = matches[index]
  const peerId = match?.peer.submission_id
  const peer = useList(useCallback(async (signal: AbortSignal) =>
    peerId ? { id: peerId, source: await api.source(delivery, peerId, signal) } : undefined, [api, delivery, peerId]))
  const other = peer.value?.id === peerId ? peer.value?.source : undefined
  const [draft, change] = useState<Draft>({ adjust: false, score: String(row.proposed_score ?? ''),
    confirmed: false, feedback: '', reason: '' })
  const published = row.status === 'PUBLISHED'
  const evidence = { rows, source: source.value, scan: scan.value, viva: viva.value }
  const invalidPeer = match && (!other || other.language !== row.language ||
    !match.other.every(range => validRange(range, lineCount(other))))
  const blocked = publishBlock(row, evidence, draft.confirmed) ||
    (invalidPeer ? 'Check the comparison source and line references.' : '')

  return <>
    <Panel title={'Review · ' + row.student_code} description={statusLabel[row.status] + ' · Risk: ' + (row.risk ?? 'Not assessed')}>
      <p>Proposed score: <strong>{row.proposed_score ?? '—'}</strong> · Published score: <strong>{published ? row.final_score ?? '—' : '—'}</strong></p>
    </Panel>
    <Panel title="Similarity" description="Mock evidence. A match alone does not establish misconduct.">
      {scan.error ? <p role="alert">Similarity unavailable. Refresh the gradebook.</p>
        : !scan.value ? <p role="status">Checking similarity…</p>
        : scan.value.availability === 'UNAVAILABLE' ? <p>{scan.value.reason === 'NO_PEER'
          ? 'No other submission in this language.' : 'Similarity provider failed.'}</p>
        : scan.value.availability === 'WAITING' ? <p>Waiting for the scan.</p>
        : scan.value.availability === 'PARTIAL' ? <p>Partial scan. Some comparisons are missing.</p>
        : !pairs.length ? <p>No comparison pairs returned.</p> : null}
      {!!pairs.length && <label className="field">Compare with
        <select aria-label="Compare with" value={index} onChange={e => select(Number(e.target.value))}>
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
    <Panel title="Viva questions" description="Lecturer only · Mock oral review">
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
    <Decision key={sid} api={api} delivery={delivery} row={row} refresh={refresh}
      draft={draft} change={change} blocked={blocked} high={high} />
  </>
}

type DecisionProps = Omit<Props, 'rows'> & {
  draft: Draft; change: (next: Draft) => void; blocked: string; high: boolean
}

function Decision({ api, delivery, row, refresh, draft, change, blocked, high }: DecisionProps) {
  const action = useAction()
  const [locked, lock] = useState(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const editable = !row.held && ['PENDING_REVIEW', 'MEET_LECTURER'].includes(row.status) && row.proposed_score !== undefined
  const update = (patch: Partial<Draft>) => { action.clear(); change({ ...draft, ...patch }) }

  async function write(intent: 'hold' | 'publish') {
    if (locked || (intent === 'publish' ? !!blocked || !editable : !canHold(row))) return
    let body
    if (intent === 'publish') {
      try { body = reviewBody(row, draft) }
      catch (error) { throw new InputError(error instanceof Error ? error.message : 'Check the score.') }
    }
    const label = body ? 'Publish ' + (body.final_score ?? row.proposed_score) + '/10 for '
      : row.held ? 'Release the hold for ' : 'Hold the score for '
    const warning = row.held && row.risk === 'low' ? ' Eligible scores may publish automatically at or after the deadline.' : ''
    if (!window.confirm(label + row.student_code + '?' + warning)) return
    lock(true)
    try {
      const key = crypto.randomUUID()
      if (body) {
        const result = await api.publish(delivery, row.submission_id, body, key)
        if (result.status !== 'PUBLISHED') throw new Error()
      } else {
        const result = await api.hold(delivery, row.submission_id, { revision: row.revision, hold: !row.held }, key)
        if (result.held === row.held || result.revision <= row.revision) throw new Error()
      }
      if (mounted.current) refresh(body ? 'Score published.' : row.held ? 'Hold released.' : 'Score held.')
    } catch (error) {
      throw new InputError(error instanceof ApiError && error.status === 409
        ? 'Review blocked or changed. Refresh the gradebook and check the evidence.'
        : 'Decision not confirmed. Refresh the gradebook before trying again.')
    }
  }

  return <Panel title="Confirm score" description="Only a published score and student feedback are shared with the student.">
    <fieldset className="v2-author" disabled={action.busy || locked}>
      {editable && <>
        {high && <label><input type="checkbox" checked={draft.confirmed}
          onChange={e => update({ confirmed: e.target.checked })} /> I completed the oral Viva with this student</label>}
        <label className="field">Decision<select aria-label="Decision" value={draft.adjust ? 'ADJUST' : 'KEEP'}
          onChange={e => update({ adjust: e.target.value === 'ADJUST' })}>
          <option value="KEEP">Keep proposed score</option><option value="ADJUST">Adjust score</option>
        </select></label>
        {draft.adjust && <>
          <label className="field">Final score (0–10)<input inputMode="decimal" value={draft.score}
            onChange={e => update({ score: e.target.value })} /></label>
          <label className="field">Private reason (lecturer only)<textarea maxLength={1500} value={draft.reason}
            onChange={e => update({ reason: e.target.value })} /></label>
        </>}
        <label className="field">Feedback for student (optional)<textarea maxLength={1500} value={draft.feedback}
          onChange={e => update({ feedback: e.target.value })} /></label>
      </>}
      {blocked && <p role="status">{blocked}</p>}
      <div className="v2-actions">
        {canHold(row) && <button className="button button-secondary" onClick={() => action.run(() => write('hold'))}>
          {row.held ? 'Release hold' : 'Hold score'}
        </button>}
        {row.status !== 'PUBLISHED' && <button className="button button-primary" disabled={!!blocked || !editable}
          onClick={() => action.run(() => write('publish'))}>Publish score</button>}
      </div>
    </fieldset>
    {action.error && <p role="alert" className="field-error">{action.error}</p>}
  </Panel>
}
