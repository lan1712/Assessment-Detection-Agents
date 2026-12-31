import { Link, useLocation, useNavigate } from 'react-router'
import { Maximum } from './SubmissionList.tsx'
import { OralQuestions, PairList } from './EvidencePanels.tsx'
import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { canHold, peerMatches, lineCount, publishBlock, reviewBody, revokeBody, type Draft, type ReviewReceipt } from './reviewModel.ts'

type Props = {
  api: V2Client; delivery: string; row: GradebookRow; rows: GradebookRow[]
  beginDecision: (submission: string) => (receipt?: ReviewReceipt) => void
  guard?: GradebookGuard & { confirming: (open: boolean) => void }
}

function Code({ row, source, ranges, oral = false, peer = false }: {
  row: GradebookRow; source: Source; ranges: LineRange[]; oral?: boolean; peer?: boolean
}) {
  const { ui } = useLanguage()
  return <MatchedCodeViewer purpose={oral ? 'oral' : ranges.length ? 'comparison' : 'source'} title={(peer ? ui('Compared with') + ' ' : ui('Source ·') + ' ') + row.student_code}
    codeId={peer ? 'peer-code' : 'matched-code'}
    detail={{ filename: row.student_code, source: source.source_code, language: source.language }}
    ranges={ranges.map(r => ({ start_line: r.from_line, end_line: r.to_line, reason: oral ? ui('Viva questions') : ui('Similarity') }))} />
}

export function V2Review({ api, delivery, row, rows, beginDecision, guard, evidenceView, oralView }: Props & { evidenceView: boolean; oralView: boolean }) {
  const { ui } = useLanguage()
  const sid = row.submission_id
  const high = row.risk === 'high' || row.status === 'MEET_LECTURER'
  const source = useList(useCallback((signal: AbortSignal) => api.source(delivery, sid, signal), [api, delivery, sid]))
  const scan = useList(useCallback((signal: AbortSignal) => api.pairs(delivery, sid, signal), [api, delivery, sid]))
  const viva = useList(useCallback((signal: AbortSignal) => high ? api.viva(delivery, sid, signal)
    : Promise.resolve([]), [api, delivery, sid, high]))
  const { pathname, search, hash, state } = useLocation()
  const [chosen, select] = useState<string>()
  const peerKey = hash === '#compare' ? state?.peer : chosen
  const matches = useMemo(() => peerMatches(row, scan.value?.pairs ?? [], rows), [row, scan.value, rows])
  const index = matches.findIndex(item => item.peer.submission_id === peerKey)
  const match = matches[index]
  const peerId = match?.peer.submission_id
  // Only this mounted review owns peer source. The board keys it by delivery and row revision.
  const peerRevision = match?.peer.revision
  const cache = useRef(new Map<string, Source>())
  const peer = useList(useCallback(async (signal: AbortSignal) => {
    if (!peerId) return
    const key = peerId + ':' + peerRevision
    const found = cache.current.get(key)
    const source = found ?? await api.source(delivery, peerId, signal)
    if (!signal.aborted) {
      // Refresh insertion order on hits so stepping through pairs evicts the least recently viewed.
      cache.current.delete(key)
      cache.current.set(key, source)
      if (cache.current.size > 5) cache.current.delete(cache.current.keys().next().value!)
    }
    return { id: peerId, revision: peerRevision, source }
  }, [api, delivery, peerId, peerRevision]))
  const other = peer.value?.id === peerId && peer.value?.revision === peerRevision ? peer.value?.source : undefined
  const [draft, change] = useState<Draft>({ adjust: row.status === 'PUBLISHED', score: String((row.status === 'PUBLISHED' ? row.final_score : row.proposed_score) ?? ''),
    confirmed: false, feedback: '', reason: '' })
  const published = row.status === 'PUBLISHED'
  const evidence = { rows, source: source.value, scan: scan.value, viva: viva.value }
  const invalidPeer = match && (!other || other.language !== row.language ||
    !match.other.every(range => validRange(range, lineCount(other))))
  const blocked = publishBlock(row, evidence, draft.confirmed, published) ||
    (matches.length && !match ? 'Select a comparison to check its source.'
      : invalidPeer ? 'Check the comparison source and line references.' : '')

  const [showSource, setShowSource] = useState(false)
  const [question, setQuestion] = useState(0)
  const [region, setRegion] = useState<number>()
  const { language } = useLanguage()
  const vi = language === 'vi'
  const navigate = useNavigate()
  useEffect(() => {
    if (hash === '#compare' && peerId) select(peerId)
  }, [hash, peerId])
  const comparing = evidenceView && hash === '#compare' && !!match
  const oral = evidenceView && oralView
  const listing = !oral && !comparing
  const partialLabel = scan.value?.availability === 'PARTIAL' ? ' · ' + ui('Partial result') : ''
  const similarityNotice = scan.value?.availability !== 'AVAILABLE'
    ? ui('Similarity alone does not establish misconduct.')
    : scan.value.provider === 'GROUP11'
      ? ui('Source: Group 1.1 Similarity API. These results do not establish misconduct.')
      : ui('Percentages and highlighted lines are simulated. They do not establish misconduct.')
  const origin = state?.origin ?? (evidenceView ? 'similarity-viva' : 'gradebook')
  function open(screen: 'compare' | 'viva' | 'gradebook', peer = peerId) {
    const grade = screen === 'gradebook'
    navigate((grade ? '/lecturer/gradebook' : '/lecturer/similarity-viva') + search + (grade ? '' : '#' + screen), {
      state: { ...state, origin, detail: true, parent: pathname, peer },
    })
  }
  const [order, setOrder] = useState<number[]>([])
  const position = order.indexOf(index)
  function step(direction: number) {
    const id = matches[order[position + direction]]?.peer.submission_id
    if (!id) return
    select(id)
    setRegion(undefined)
    navigate(pathname + search + hash, { replace: true, state: { ...state, peer: id } })
  }
  function pick(i: number, sequence: number[]) {
    setOrder(sequence)
    const id = matches[i]?.peer.submission_id
    if (!id) return
    select(id)
    setRegion(undefined)
    open('compare', id)
  }
  const selectedQuestion = viva.value?.[question]
  const ranges = (all: LineRange[]) => region === undefined ? all : all.slice(region, region + 1)
  useEffect(() => {
    if (!oral && !comparing) return
    for (const id of ['matched-code', 'peer-code']) {
      const el = document.getElementById(id)
      const first = el?.querySelector<HTMLElement>('.is-matched')
      if (el && first) el.scrollTop += first.getBoundingClientRect().top - el.getBoundingClientRect().top - 30
    }
  }, [oral, comparing, question, region, source.value, other])
  const validSource = source.value && source.value.language === row.language
  const ownCode = validSource && source.value
    ? <Code row={row} source={source.value} oral={oral} ranges={oral ? selectedQuestion?.evidence_lines ?? [] : comparing && match ? ranges(match.own) : []} />
    : <p role="status">{source.error || source.value ? ui('Source unavailable.') : ui('Loading source…')}</p>
  const fromGrade = state?.parent === '/lecturer/gradebook'
  const gradeLabel = vi ? 'Mở trong bảng điểm' : 'Open in Gradebook'
  const goGrade = !fromGrade && <button className={comparing ? 'text-link gb-peer-grade' : 'button button-secondary'}
    type="button" aria-label={gradeLabel} onClick={() => open('gradebook')}>
    {comparing ? ui('Gradebook') + ' · ' + row.student_code + ' →' : gradeLabel}
  </button>
  const questionsReady = !!validSource && !!viva.value && viva.value.length >= 2 && viva.value.length <= 3 &&
    viva.value.every(q => q.question.trim() && q.expected_answer.trim() && q.evidence_lines.length &&
      q.evidence_lines.every(r => validRange(r, lineCount(source.value!))))
  return <div className="gb-detail">
    <div className="gb-heading">
      <div><h2>{oral ? (vi ? 'Vấn đáp ·' : 'Viva ·') : comparing ? '' : ui('Review ·')} {row.student_code}{comparing && match && <> ↔ {match.peer.student_code} · {match.percent}%{partialLabel}</>}</h2>
        <span>{ui(statusLabel[row.status])} · {row.language === 'cpp' ? 'C++' : 'Python'} · {ui('Risk')} {ui(row.risk ?? 'Not assessed')}</span>
      </div>
      {evidenceView && !comparing && goGrade}
    </div>
    {evidenceView && hash === '#compare' && scan.value && !match &&
      <p role="alert">{ui('Invalid comparison')}</p>}
    <div className={evidenceView ? 'gb-review gb-analysis' : 'gb-review'} hidden={!listing}>
      <div className="gb-evidence">
        <Panel title={vi ? 'Bài nộp tương đồng' : 'Similar submissions'} description={similarityNotice}>
          <div className="gb-stats">
            <span>{ui('Max observed similarity')} <span><Maximum row={row} />{partialLabel}</span></span>
            <span>{vi ? 'Cặp đối chiếu' : 'Comparisons'} <strong>{scan.value && scan.value.availability !== 'UNAVAILABLE' && scan.value.availability !== 'WAITING' ? matches.length : '—'}</strong></span>
          </div>
          {scan.error ? <p role="alert">{ui('Similarity unavailable. Refresh the gradebook.')}</p>
        : !scan.value ? <p role="status">{ui('Checking similarity…')}</p>
        : scan.value.availability === 'UNAVAILABLE' ? <p>{scan.value.reason === 'NO_PEER'
          ? ui('No other submission in this language.') : ui('Similarity provider failed.')}</p>
        : scan.value.availability === 'WAITING' ? <p>{ui('Waiting for the scan.')}</p>
        : scan.value.availability === 'PARTIAL' ? <p>{ui('Partial scan. Some comparisons are missing.')}</p>
        : !matches.length ? <p>{ui(scan.value.pairs.length ? 'Invalid comparison' : 'No comparison pairs returned.')}</p> : null}
          {!!matches.length && <PairList peers={matches} active={index} choose={pick} detailed={evidenceView && origin !== 'gradebook'} />}
        </Panel>
        <details className="gb-source" onToggle={event => setShowSource(event.currentTarget.open)}><summary>{vi ? 'Xem mã nguồn' : 'View source'}</summary>{listing && showSource && ownCode}</details>
      </div>
      <div>
        {high && <div className="gb-oral-link">
          <button type="button" className="text-link" onClick={() => open('viva')}>
            {draft.confirmed ? (vi ? 'Đã xác nhận vấn đáp ✓' : 'Viva confirmed ✓') : (vi ? 'Đến phần vấn đáp' : 'Go to Viva')}
          </button>
        </div>}
        {(!evidenceView || origin === 'gradebook' || fromGrade) && <div hidden={evidenceView}>
          <Decision key={sid} api={api} guard={guard} delivery={delivery} row={row} beginDecision={beginDecision}
            draft={draft} change={change} blocked={blocked} inactive={evidenceView} />
        </div>}
      </div>
    </div>
    {comparing && match && <>
      <div className="gb-tools">
        {position >= 0 && order.length > 1 && <div className="gb-pages">
          <button type="button" className="button button-secondary" disabled={position === 0}
            aria-label={vi ? 'Cặp trước' : 'Previous pair'} onClick={() => step(-1)}>‹</button>
          <span role="status">{position + 1} / {order.length}</span>
          <button type="button" className="button button-secondary" disabled={position === order.length - 1}
            aria-label={vi ? 'Cặp sau' : 'Next pair'} onClick={() => step(1)}>›</button>
        </div>}
        {match.own.length === match.other.length && match.own.length > 1 &&
          <button type="button" className="button button-secondary" onClick={() => setRegion(undefined)}>{vi ? 'Tất cả vùng' : 'All ranges'}</button>}
        {match.own.length === match.other.length && match.own.length > 1 && match.own.map((_, i) => <button type="button" key={i} className="button button-secondary" aria-pressed={region === i}
          onClick={() => setRegion(i)}>{vi ? 'Vùng ' : 'Match '}{i + 1}</button>)}
      </div>
      <div className="gb-split v2-comparison" data-highlight={region === undefined ? 'all' : region % 2}>
        <div>{goGrade}{ownCode}</div>
        <div>
        {!fromGrade && <Link className="text-link gb-peer-grade" data-peer-grade to={'/lecturer/gradebook?' +
          new URLSearchParams({ class: new URLSearchParams(search).get('class') ?? '', delivery, submission: match.peer.submission_id })}>
          {ui('Gradebook')} · {match.peer.student_code} →
        </Link>}
        {other && !invalidPeer ? <Code row={match.peer} source={other} ranges={ranges(match.other)} peer />
          : <p role="status">{peer.error || other ? ui('Comparison evidence unavailable.') : ui('Loading comparison…')}</p>}
        </div>
      </div>
      <p>{similarityNotice}</p>
    </>}
    {oral && <div className="gb-split v2-comparison">
      {ownCode}
      {!high ? <p>{ui('Viva is not required.')}</p>
        : viva.error || (source.value && viva.value && !questionsReady) ? <p role="alert">{ui('Viva evidence is incomplete or unavailable. Refresh the gradebook.')}</p>
        : !viva.value ? <p role="status">{ui('Loading questions…')}</p>
        : <OralQuestions questions={viva.value} index={question} select={setQuestion} confirmed={draft.confirmed}
          disabled={!questionsReady || !!guard?.blocked || !!guard?.warning || !guard}
          confirm={confirmed => change({ ...draft, confirmed })} />}
    </div>}
  </div>
}

type DecisionProps = Omit<Props, 'rows'> & {
  inactive: boolean; draft: Draft; change: (next: Draft) => void; blocked: string
}

// Staging returns PENDING_REVIEW after a revoke without a history flag.
// Remember only IDs for this API session; never infer prior decisions from a revision number.
const revoked = new WeakMap<V2Client, Set<string>>()

type Intent = 'hold' | 'publish' | 'revoke' | 'regrade'
type Confirmation = { intent: Intent; body?: Review; title: string; message: (translate: (text: string) => string) => string; submit: string }

function Decision({ api, delivery, row, beginDecision, draft, change, blocked, guard, inactive }: DecisionProps) {
  const { ui } = useLanguage()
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
    if ((invalidPublication || (inactive && confirmation)) && !writing) {
      show(undefined)
      guard?.confirming(false)
    }
  }, [invalidPublication, writing, guard, inactive, confirmation])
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
        message: translate => translate('Regrade') + ' ' + row.student_code + translate('? The score will stay unpublished until review.'),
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
    function message(translate: (text: string) => string) {
      const label = revoking ? translate('Revoke the published score for') + ' '
        : body ? (published ? translate('Change') + ' ' + (row.final_score ?? translate('the published score')) + ' ' + translate('to') + ' ' : translate('Publish') + ' ') +
          (body.final_score ?? row.proposed_score) + translate('/10 for') + ' '
        : row.held ? translate('Release the hold for') + ' ' : translate('Hold the score for') + ' '
      const warning = revoking ? ' ' + translate('The student will no longer see the score or feedback.')
        : published && !draft.feedback.trim() ? ' ' + translate('This will remove any previous lecturer feedback.')
        : row.held && row.risk === 'low' ? ' ' + translate('Eligible scores may publish automatically at or after the deadline.') : ''
      return label + row.student_code + '?' + warning
    }
    setConfirmation({
      intent, body, message,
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

  return <Panel title={published ? ui('Published score') : ui('Confirm score')} description={ui('Only a published score and student feedback are shared with the student.')}>
    <div className="gb-stats">
      <span>{ui('Simulated proposal:')} <strong>{row.proposed_score ?? '—'}</strong></span>
      <span>{ui('Published score')} <strong>{published ? row.final_score ?? '—' : '—'}</strong></span>
    </div>
    {published && <p>{ui(publicationLabel(row) ?? '')}</p>}
    <fieldset className="v2-author" disabled={action.busy || locked}>
      {published && mode === 'view' && <>
        <p>{ui('This score is already published.')}</p>
        <div className="v2-actions">
          <button className="button button-secondary" onClick={() => choose('adjust')}>{ui('Edit published score')}</button>
          <button className="button button-secondary" onClick={() => choose('revoke')}>{ui('Revoke score')}</button>
        </div>
      </>}
      {revoking && <>
        <p>{ui('The student will no longer see this score or its feedback. You can review and publish again.')}</p>
        <label className="field">{ui('Private reason for revocation')}<textarea maxLength={1500} value={draft.reason}
          onChange={e => update({ reason: e.target.value })} /></label>
      </>}
      {editable && <>
        {!published && <label className="field">{ui('Decision')}<select aria-label={ui('Decision')} value={draft.adjust ? 'ADJUST' : 'KEEP'}
          onChange={e => update({ adjust: e.target.value === 'ADJUST' })}>
          <option value="KEEP">{ui('Keep proposed score')}</option><option value="ADJUST">{ui('Adjust score')}</option>
        </select></label>}
        {draft.adjust && <>
          <label className="field">{ui('Final score (0–10)')}<input inputMode="decimal" value={draft.score}
            onChange={e => update({ score: e.target.value })} /></label>
          <label className="field">{ui('Private reason (lecturer only)')}<textarea maxLength={1500} value={draft.reason}
            onChange={e => update({ reason: e.target.value })} /></label>
        </>}
        {published && <p>{ui('New feedback replaces the previous comment. Leave blank to remove it.')}</p>}
        <label className="field">{ui('Feedback for student (optional)')}<textarea maxLength={1500} value={draft.feedback}
          onChange={e => update({ feedback: e.target.value })} /></label>
      </>}
      {blocked && !revoking && (!published || editable) && <p role="status">{ui(blocked)}</p>}
      <div className="v2-actions">
        {regradeAllowed && <button className="button button-secondary" disabled={!!guard?.blocked} onClick={() => action.run(() => prepare('regrade'))}>
          {ui('Regrade submission')}
        </button>}
        {holdAllowed && <button className="button button-secondary" disabled={!!guard?.blocked} onClick={() => action.run(() => prepare('hold'))}>
          {row.held ? ui('Release hold') : ui('Hold score')}
        </button>}
        {(!published || editable) && <button className="button button-primary" disabled={!!guard?.blocked || !!blocked || !editable}
          onClick={() => action.run(() => prepare('publish'))}>{published ? ui('Publish correction') : ui('Publish score')}</button>}
        {revoking && <button className="button button-danger" disabled={!!guard?.blocked || !draft.reason.trim()}
          onClick={() => action.run(() => prepare('revoke'))}>{ui('Confirm revocation')}</button>}
        {published && mode !== 'view' && <button className="button button-secondary" onClick={() => choose('view')}>{ui('Cancel')}</button>}
      </div>
    </fieldset>
    {!confirmation && guard?.blocked && <p role="status">{ui(guard.blocked)}</p>}
    {confirmation && !inactive && !warning && <ClassModal title={ui(confirmation.title)} busy={writing} close={() => setConfirmation(undefined)}>
      <div className="grade-confirm">
        <p className="class-info">{confirmation.message(ui)}</p>
        {guard?.blocked && !writing && <p role="status">{ui(guard.blocked)}</p>}
        <div className="class-dialog-actions">
          <button type="button" data-initial className="button button-secondary" disabled={locked}
            onClick={() => setConfirmation(undefined)}>{ui('Cancel')}</button>
          <button type="button" className={'button ' + (confirmation.intent === 'revoke' ? 'class-danger' : 'button-primary')}
            disabled={locked || invalidPublication || !!guard?.blocked} onClick={() => action.run(() => write(confirmation))}>
            {locked ? ui('Saving…') : ui(confirmation.submit)}
          </button>
        </div>
      </div>
    </ClassModal>}
    {(warning || action.error) && <p role="alert" className="field-error">{ui(warning || action.error)}</p>}
  </Panel>
}
