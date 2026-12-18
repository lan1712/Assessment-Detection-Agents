import { formatScore } from '../../../shared/display.ts'
import { useState } from 'react'
import { Panel } from '../../../shared/components/Panel.tsx'
import type { PollState } from '../../../shared/polling.ts'
import { ApiError } from '../../../shared/api/errors.ts'
import { publishReview, validScore, type Evaluation } from './review.api.ts'
import type { ReviewDetail } from './review.api.ts'
import type { Source } from '../../../shared/api/source.ts'
import { publicationBlock, riskLabel } from '../similarity.ts'

type Props = {
  token: string
  assignment: string
  submission: string
  evaluation: Evaluation | null
  waitingMessage?: string
  source: Source | null
  similarity: ReviewDetail['similarity']
  blocker: ReviewDetail['assessment_blocker']
  refreshState: PollState
  reload: () => void
}

export function LockedPublication({ message }: { message: string }) {
  return <Panel title="Review and publish">
    <div className="assignment-form-list">
      <div className="review-ai-score"><span>Final score</span><strong>— / 10</strong></div>
      <p className="body-copy" role="status">{message}</p>
      <button className="button button-primary" type="button" disabled>Publish score</button>
    </div>
  </Panel>
}

export function PublishForm({ token, assignment, submission, evaluation, source, similarity, blocker, refreshState, reload, waitingMessage }: Props) {
  const [adjust, setAdjust] = useState(false)
  const [score, setScore] = useState(evaluation?.ai_score ?? '')
  const [reason, setReason] = useState('')
  const [viva, setViva] = useState(false)
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(false)
  if (evaluation?.publication_status === 'PUBLISHED') {
    return <Panel title="Review and publish" description="Published result">
      <strong>Final score {formatScore(evaluation.final_score)} / 10</strong>
      <p className="body-copy">{evaluation.review_event?.decision} {evaluation.review_event?.reason}</p>
    </Panel>
  }
  if (blocker) return <LockedPublication message={'Assessment blocked: ' + blocker.code} />
  if (!evaluation || !validScore(evaluation.ai_score)) {
    return <LockedPublication message={waitingMessage ?? 'Waiting for a valid AI score. Check Processing jobs for progress.'} />
  }
  const evaluationId = evaluation.evaluation_id
  if (!evaluationId || evaluation.publication_status !== 'PENDING_REVIEW') {
    return <LockedPublication message="This assessment is not ready for lecturer review." />
  }
  const issue = publicationBlock(evaluation.viva_questions, similarity, source?.source_code)
  if (issue) return <LockedPublication message={issue} />
  const highRisk = riskLabel(similarity?.risk_level ?? null) === 'High'
  const canPublish = refreshState === 'idle' && viva && (!highRisk || checked)
  const finalScore = adjust ? score : evaluation.ai_score

  async function publish() {
    if (!canPublish || busy || uncertain) return
    if (!window.confirm('Publish ' + finalScore + ' / 10 to the student? This decision is final.')) return
    setBusy(true)
    setError('')
    try {
      await publishReview(token, assignment, submission, {
        evaluation_id: evaluationId, viva_confirmed: viva,
        decision: adjust ? 'ADJUST' : 'KEEP', final_score: score, reason,
      })
      reload()
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'REVIEW_REQUIRED') {
        setError('This evaluation is not eligible for publication. Refresh to check the assessment and rubric.')
      } else if (cause instanceof ApiError && cause.code === 'REVIEW_CONFLICT') {
        setUncertain(true)
        setError('A different review decision exists. Check the latest decision.')
      } else if (cause instanceof TypeError || (cause instanceof ApiError && (cause.status >= 500 || cause.status === 409))
        || (cause instanceof Error && cause.message === 'Publication could not be confirmed.')) {
        setUncertain(true)
        setError('Check the current review decision before trying again. Publication may have already completed.')
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not publish.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel title="Review and publish" description="Publishing immediately releases the final score to the student.">
      <fieldset disabled={busy || uncertain} className="assignment-form-list">
        <label className="field">Decision
          <select value={adjust ? 'ADJUST' : 'KEEP'} onChange={event => setAdjust(event.target.value === 'ADJUST')}>
            <option value="KEEP">Keep AI score ({formatScore(evaluation.ai_score)})</option>
            <option value="ADJUST">Adjust final score</option>
          </select>
        </label>
        {adjust && <>
          <label className="field">Final score (0–10)
            <input inputMode="decimal" value={score} onChange={event => setScore(event.target.value)} />
          </label>
          <label className="field">Reason for adjustment
            <textarea maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} />
          </label>
        </>}
        {highRisk && <label className="assignment-checkbox">
          <input type="checkbox" checked={checked} onChange={event => setChecked(event.target.checked)} />
          I reviewed the high-risk similarity evidence.
        </label>}
        <label className="assignment-checkbox">
          <input type="checkbox" checked={viva} onChange={event => setViva(event.target.checked)} />
          I confirm the Viva review.
        </label>
        {refreshState !== 'idle' && refreshState !== 'refreshing' &&
          <p className="field-error" role="status">Refresh the review before publishing. Your edits are preserved.</p>}
        <button type="button" disabled={!canPublish} className="button button-primary" onClick={publish}>
          {busy ? 'Publishing…' : 'Publish score'}
        </button>
      </fieldset>
      {error && <p role="alert" className="field-error">{error}</p>}
      {uncertain && <button className="button button-secondary" onClick={reload}>Check decision</button>}
    </Panel>
  )
}
