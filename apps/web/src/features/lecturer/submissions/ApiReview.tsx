import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { getSource, type Source } from '../../../shared/api/source.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { getAssignment } from '../assignments/assignment.api.ts'
import type { LecturerAssignmentDetail } from '../assignments/assignment.types.ts'
import { Evidence } from './Evidence.tsx'
import { PublishForm } from './PublishForm.tsx'
import { VivaQuestions } from './components/VivaQuestions.tsx'
import { UnavailableReview, useReviewSection } from './reviewSections.tsx'
import { getReview, validScore, type ReviewDetail } from './review.api.ts'
import { jobLabel, jobTone, latestJobs, reviewDelay } from '../lecturerPresentation.ts'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { useBeforeDeadline } from '../../../shared/useBeforeDeadline.ts'
import { evidenceSummary } from './evidenceSummary.ts'
import { usePolling } from '../../../shared/usePolling.ts'
import { RefreshStatus } from '../../../shared/components/RefreshStatus.tsx'

type Props = { token: string; assignment: string; submission: string }
type Data = { detail: ReviewDetail; source: Source | null; task: LecturerAssignmentDetail }

export function ApiReview({ token, assignment, submission }: Props) {
  const fromEvidence = useLocation().state?.fromEvidence === true
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  function reload() {
    setData(null)
    setError('')
    setRevision(n => n + 1)
  }
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    void Promise.all([
      getReview(token, assignment, submission, controller.signal),
      getSource(token, assignment, submission).catch(() => null),
      getAssignment(token, assignment),
    ]).then(([detail, source, task]) => {
      if (active) setData({ detail, source, task })
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : 'Review unavailable.')
    })
    return () => { active = false; controller.abort() }
  }, [token, assignment, submission, revision])

  const ready = Boolean(data)
  const beforeDeadline = useBeforeDeadline(data?.task.assignment.deadline_at)
  useReviewSection(ready)

  const delay = data ? reviewDelay(data.detail) : null
  const polling = usePolling(token, ready ? submission : undefined, delay,
    signal => getReview(token, assignment, submission, signal),
    detail => setData(current => current && { ...current, detail }))

  if (!data) return <>
    {error ? <FeedbackState kind="error" title="Review unavailable" message={error}
      action={{ label: 'Try again', onClick: reload }} /> :
      <FeedbackState kind="loading" title="Loading review" message="Fetching submission and evidence." />}
    <UnavailableReview message={error ? 'Retry loading the review to see the latest evidence and score.' : 'Loading review data…'} />
  </>

  const { task, detail, source } = data
  const { evaluation, similarity, jobs } = detail
  const summary = evidenceSummary(detail, beforeDeadline && task.assignment.status === 'OPEN')
  const latest = latestJobs(detail)
  const questions = Array.isArray(evaluation?.viva_questions) ? evaluation.viva_questions : []
  return (
    <>
      <PageHeader title="Submission review" eyebrow={task.assignment.title}
        description={detail.student_code + ' · ' + detail.display_name}
        action={<><Link className="button button-secondary" to={'/lecturer/' + (fromEvidence ? 'similarity-viva' : 'gradebook') + '?assignment=' + encodeURIComponent(assignment)}>
          {fromEvidence ? 'Similarity & Viva' : 'Gradebook'}</Link>
          <a className="button button-secondary" href="#grading">Review and publish</a></>} />
      {detail.provenance?.source_mode === 'MOCK' && <p className="mock-data-notice">Mock data · Synthetic assessment evidence. Publication writes to the backend.</p>}
      <div className="review-grid">
        <section className="review-main-column">
          <Panel title="Assessment evidence" description={detail.submission.original_filename}>
            <div className="evidence-summary">
              <div className="detail-pair"><span>Judge · Test results</span><strong>{summary.judge}</strong></div>
              <div className="detail-pair"><span>Static analysis</span><strong>{summary.staticAnalysis}</strong></div>
              <div className="detail-pair"><span>Similarity</span><strong>{summary.similarity}</strong></div>
            </div>
            <p role="status" className="body-copy">{summary.message}</p>
          </Panel>
          <div id="similarity" tabIndex={-1}>
            <Evidence similarity={similarity} source={source} jobs={jobs} blocker={detail.assessment_blocker?.code} />
          </div>
          <div id="jobs" />
          <Panel title="Processing jobs" description="Submission jobs only. Batch scans may not appear here."
            action={source ? <RefreshStatus {...polling} /> :
              <button type="button" className="button button-secondary" onClick={reload}>Reload source</button>}>
            {!jobs.length && <p>No jobs recorded.</p>}
            {jobs.map(job => <div className="detail-pair" key={job.id}>
              <span>{job.stage} · generation {job.generation}{latest.get(job.stage) !== job && ' (previous)'}</span>
              <StatusBadge tone={latest.get(job.stage) === job ? jobTone(job.state) : 'neutral'}>{jobLabel(job.state)}</StatusBadge>
            </div>)}
            {detail.assessment_blocker && <p role="alert">Assessment blocked · {detail.assessment_blocker.code}</p>}
          </Panel>
        </section>
        <aside className="review-side-column">
          <div id="grading" tabIndex={-1}>
            <PublishForm key={JSON.stringify([evaluation?.evaluation_id, evaluation?.ai_score])}
              token={token} assignment={assignment} submission={submission}
              evaluation={evaluation} similarity={similarity} source={source} blocker={detail.assessment_blocker}
              waitingMessage={!evaluation ? 'A scored assessment is required before you can publish.' : undefined}
              refreshState={polling.state} reload={reload} />
          </div>
          {evaluation ?
            <Panel title="AI assessment" description={evaluation.publication_status?.replaceAll('_', ' ') ?? 'Status unavailable'}>
              <div className="review-ai-score"><span>AI score</span><strong>{validScore(evaluation.ai_score) ? evaluation.ai_score : '—'} / 10</strong></div>
              {evaluation.criterion_scores?.map(item => (
                <div className="review-test-card" key={item.criterion_key}>
                  <div>
                    <strong>{task.rubric.find(c => c.criterion_key === item.criterion_key)?.label ?? item.criterion_key}</strong>
                    <span>{item.score} / {item.max_score}</span>
                  </div>
                  <p>{item.reasoning}</p>
                </div>
              ))}
              <p className="body-copy">{evaluation.feedback_for_student}</p>
            </Panel>
            : <Panel title="AI assessment"><p className="body-copy">No AI score yet. Assessment requires Judge, Static and Similarity evidence.</p><a className="text-link" href="#jobs">View processing jobs</a></Panel>}
          <VivaQuestions key={evaluation?.evaluation_id} questions={questions} source={source?.source_code}
            emptyMessage={evaluation ? undefined : 'Questions will appear here if the assessment includes them.'} />
        </aside>
      </div>
    </>
  )
}
