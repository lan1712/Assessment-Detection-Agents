import { formatScore } from '../../../shared/display.ts'
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../auth/useAuth.ts'
import { ApiReview } from './ApiReview.tsx'
import { LockedPublication } from './PublishForm.tsx'
import { UnavailableReview, useReviewSection } from './reviewSections.tsx'
import { validScore } from './review.api.ts'
import { useParams } from 'react-router'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { MatchedCodeViewer } from './components/MatchedCodeViewer.tsx'
import { ReviewForm } from './components/ReviewForm.tsx'
import { ReportPair } from '../../../mocks/PairComparison.tsx'
import { SimilarityReport } from './components/SimilarityReport.tsx'
import { VivaQuestions } from './components/VivaQuestions.tsx'
import { getMockReviewState, getMockSimilarityReport, getMockSubmissionDetail, getMockVivaQuestions } from './submissionReview.mock.api.ts'
import type { LecturerSubmissionDetail, MockReviewState, MockSimilarityReport, MockVivaQuestion } from './submissionReview.types.ts'

export function SubmissionReviewPage() {
  const { mode, accessToken } = useAuth()
  const { assignmentId, submissionId } = useParams()
  if (mode === 'mock') return <MockReview />
  if (!assignmentId || !submissionId || !accessToken) {
    return <><FeedbackState kind="error" title="Assignment required" message="Open this submission from the assignment gradebook." />
      <UnavailableReview message="Select a submission in Gradebook to review its score." /></>
  }
  return <ApiReview key={assignmentId + submissionId} assignment={assignmentId} submission={submissionId} token={accessToken} />
}

function MockReview() {
  const { submissionId = '' } = useParams()
  const [detail, setDetail] = useState<LecturerSubmissionDetail | null>(null)
  const [similarity, setSimilarity] = useState<MockSimilarityReport | null>(null)
  const [questions, setQuestions] = useState<MockVivaQuestion[]>([])
  const [review, setReview] = useState<MockReviewState | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadReview = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [submission, report, viva, reviewState] = await Promise.all([
        getMockSubmissionDetail(submissionId),
        getMockSimilarityReport(submissionId),
        getMockVivaQuestions(submissionId),
        getMockReviewState(submissionId),
      ])
      if (!submission || !reviewState) throw new Error('No synthetic submission was found for this link.')
      setDetail(submission)
      setSimilarity(report)
      setQuestions(viva)
      setReview(reviewState)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load mock submission details.')
    } finally {
      setLoading(false)
    }
  }, [submissionId])

  useEffect(() => { void loadReview() }, [loadReview])
  useReviewSection(Boolean(!loading && !error && detail && review))

  if (loading || error || !detail || !review) return <>
    <PageHeader eyebrow="Lecturer workspace · Mock data" title="Submission review" />
    {loading ? <FeedbackState kind="loading" title="Loading mock review" message="Loading synthetic submission, similarity, and Viva details." /> :
      <FeedbackState kind="error" title="Submission review unavailable" message={error ?? 'Synthetic review data is incomplete.'} action={{ label: 'Try again', onClick: () => void loadReview() }} />}
    <UnavailableReview message="Mock review data is not available yet." />
  </>

  const verdictLabel = detail.verdict.replace('_', ' ').toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase())
  return <>
    <PageHeader eyebrow="Lecturer workspace · Mock data" title="Submission review" description={`${detail.assignment_title} · ${detail.learner_label}`} action={<StatusBadge tone={detail.verdict === 'ACCEPTED' ? 'positive' : detail.verdict === 'WRONG_ANSWER' ? 'danger' : 'pending'}>{verdictLabel}</StatusBadge>} />
    <p className="mock-data-notice"><strong>Mock data:</strong> this submission, assessment, similarity report, Viva content, and review workflow are synthetic. Changes stay in this browser session and do not call the backend.</p>
    <div className="submission-summary-grid">
      <div><span>Submission ID</span><strong>{detail.submission_id}</strong></div>
      <div><span>Uploaded file</span><strong>{detail.filename}</strong></div>
      <div><span>Language</span><strong>{detail.language === 'cpp' ? 'C++' : 'Python'}</strong></div>
      <div><span>Test verdict</span><strong>{verdictLabel}</strong></div>
    </div>
    <div id="similarity" tabIndex={-1}><SimilarityReport report={similarity} />
      <ReportPair detail={detail} report={similarity} />
    </div>
    <div className="review-grid">
      <div className="review-main-column">
        <Panel title="Test case results" description="Synthetic test outcomes · no code is run by this page.">
          <div className="review-test-list">{detail.test_cases.map(testCase => <article className="review-test-card" key={testCase.name}><div><strong>{testCase.name}</strong><StatusBadge tone={testCase.verdict === 'PASSED' ? 'positive' : testCase.verdict === 'FAILED' ? 'danger' : 'neutral'}>{testCase.verdict.replace('_', ' ')}</StatusBadge></div><p>Expected: <code>{testCase.expected_output}</code></p><p>Actual: <code>{testCase.actual_output ?? 'Not run'}</code></p></article>)}</div>
        </Panel>
        <MatchedCodeViewer detail={detail} ranges={similarity?.matched_ranges ?? []} />
      </div>
      <aside className="review-side-column">
        <Panel title="AI assessment" description="Synthetic criterion-level suggestion">
          <div className="review-ai-score"><span>Suggested score</span><strong>{detail.ai_score ? `${formatScore(detail.ai_score)} / 10` : 'Not available'}</strong></div>
          {detail.criterion_scores.length ? <ul className="check-list review-criterion-list">{detail.criterion_scores.map(item => <li key={item.criterion_key}><span>{item.label}</span><strong>{item.score} / {item.max_score}</strong></li>)}</ul> : <FeedbackState kind="empty" title="No criterion scores" message="This synthetic submission has not been scored yet." />}
          <p className="body-copy">{detail.feedback}</p>
        </Panel>
        <Panel title="Similarity context" description="Human review signal only">
          <div className="detail-pair"><span>Risk</span><strong>{similarity?.risk ?? 'Unavailable'}</strong></div>
          <div className="detail-pair"><span>Matched ranges</span><strong>{similarity?.matched_ranges.length ?? 0}</strong></div>
          <p className="body-copy">Similarity is a triage signal for Lecturer review, not a misconduct conclusion.</p>
        </Panel>
      </aside>
    </div>
    <div className="review-grid review-actions-grid">
      <VivaQuestions questions={questions} source={detail.source} emptyMessage="There are no synthetic prompts for this submission." />
      {!validScore(detail.ai_score) && !review.published ? <LockedPublication message="Waiting for a mock AI score." /> :
        <ReviewForm key={detail.submission_id} submissionId={detail.submission_id} aiScore={detail.ai_score} highRisk={similarity?.risk === 'High'} initialReview={review} />}
    </div>
  </>
}
