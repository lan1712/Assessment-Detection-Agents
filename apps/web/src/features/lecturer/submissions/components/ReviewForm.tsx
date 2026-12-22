import { formatDateTime, formatScore } from '../../../../shared/display.ts'
import { useEffect, useState } from 'react'
import { FeedbackState } from '../../../../shared/components/FeedbackState.tsx'
import { Panel } from '../../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../../shared/components/StatusBadge.tsx'
import { mockPublicationBlock, publishMockReview, saveMockReview } from '../submissionReview.mock.api.ts'
import type { MockReviewState } from '../submissionReview.types.ts'

const validScore = /^(?:0(?:\.\d{1,2})?|[1-9](?:\.\d{1,2})?|10(?:\.0{1,2})?)$/

export function ReviewForm({ submissionId, aiScore, highRisk, initialReview }: {
  submissionId: string
  aiScore: string | null
  highRisk: boolean
  initialReview: MockReviewState
}) {
  const [review, setReview] = useState(initialReview)
  const [score, setScore] = useState(initialReview.final_score ?? aiScore ?? '')
  const [note, setNote] = useState(initialReview.note)
  const [similarityReviewed, setSimilarityReviewed] = useState(initialReview.similarity_reviewed)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [confirmPublish, setConfirmPublish] = useState(false)

  useEffect(() => {
    setReview(initialReview)
    setScore(initialReview.final_score ?? aiScore ?? '')
    setNote(initialReview.note)
    setSimilarityReviewed(initialReview.similarity_reviewed)
  }, [aiScore, initialReview, submissionId])

  const isDirty = score !== (review.final_score ?? '') || note !== review.note || similarityReviewed !== review.similarity_reviewed
  const canSave = validScore.test(score) && (!highRisk || similarityReviewed) && !busy && !review.published
  const issue = mockPublicationBlock(submissionId)
  const canPublish = !issue && review.reviewed && !isDirty && Boolean(review.final_score) && (!highRisk || review.similarity_reviewed) && !busy && !review.published

  async function saveReview() {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const saved = await saveMockReview(submissionId, { final_score: score, note, similarity_reviewed: similarityReviewed })
      setReview(saved)
      setScore(saved.final_score ?? '')
      setNote(saved.note)
      setSimilarityReviewed(saved.similarity_reviewed)
      setMessage('Mock review saved in this session. No backend request was sent.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save mock review.')
    } finally {
      setBusy(false)
    }
  }

  async function confirmAndPublish() {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const published = await publishMockReview(submissionId)
      setReview(published)
      setConfirmPublish(false)
      setMessage('Mock result published in this session. No backend request was sent.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not publish mock result.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <Panel title="Lecturer review and publication" description="Mock workflow · score and note changes remain local to this browser session.">
      {issue && !review.published && <p role="alert">Publication blocked: {issue}</p>}
      <div className="review-state-row"><span>Review state</span><StatusBadge tone={review.published ? 'positive' : review.reviewed ? 'info' : 'pending'}>{review.published ? 'Mock published' : review.reviewed ? 'Reviewed' : 'Needs review'}</StatusBadge></div>
      <label className="field review-score-field">Final score (0–10)<input inputMode="decimal" max="10" min="0" onChange={event => { setScore(event.target.value); setMessage(null) }} placeholder={aiScore ?? '0.00'} step="0.01" type="number" value={score} /><span className="field-hint">AI suggestion: {aiScore ? `${formatScore(aiScore)} / 10` : 'not available'}. Enter the final score for this synthetic review.</span></label>
      <label className="field">Lecturer note<textarea onChange={event => { setNote(event.target.value); setMessage(null) }} placeholder="Write a synthetic review note…" rows={3} value={note} /></label>
      {highRisk && <label className="review-confirm-check"><input checked={similarityReviewed} disabled={review.published} onChange={event => { setSimilarityReviewed(event.target.checked); setMessage(null) }} type="checkbox" /><span>I reviewed the highlighted similarity evidence in context. A similarity signal is not a misconduct finding.</span></label>}
      {!validScore.test(score) && <p className="review-validation" role="alert">Enter a score from 0 to 10 with up to two decimal places.</p>}
      {error && <FeedbackState kind="error" title="Mock review action failed" message={error} />}
      {message && <p className="inline-note" role="status">{message}</p>}
      {review.published_at && <p className="review-published-at">Mock published {formatDateTime(review.published_at)}.</p>}
      <div className="form-actions review-actions"><button className="button button-secondary" disabled={!canSave} onClick={() => void saveReview()} type="button">{busy ? 'Saving…' : 'Save mock review'}</button><button className="button button-primary" disabled={!canPublish} onClick={() => setConfirmPublish(true)} type="button">Publish mock result</button></div>
      {!review.reviewed && <p className="field-hint">Save the review before publication. High-risk items must also have similarity review confirmed.</p>}
    </Panel>
    {confirmPublish && <div className="mock-confirm-backdrop"><section aria-labelledby="publish-confirm-title" aria-modal="true" className="mock-confirm-dialog" role="dialog"><h2 id="publish-confirm-title">Publish this mock result?</h2><p>This only changes synthetic preview state in this browser session. No result will be sent to the backend or students.</p><div className="form-actions"><button className="button button-secondary" disabled={busy} onClick={() => setConfirmPublish(false)} type="button">Cancel</button><button className="button button-primary" disabled={busy} onClick={() => void confirmAndPublish()} type="button">{busy ? 'Publishing…' : 'Confirm mock publish'}</button></div></section></div>}
  </>
}
