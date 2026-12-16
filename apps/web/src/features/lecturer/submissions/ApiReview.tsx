import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { getSource, type Source } from '../../../shared/api/source.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { getAssignment } from '../assignments/assignment.api.ts'
import type { LecturerAssignmentDetail } from '../assignments/assignment.types.ts'
import { Evidence } from './Evidence.tsx'
import { PublishForm } from './PublishForm.tsx'
import { getReview, type ReviewDetail } from './review.api.ts'

type Props = { token: string; assignment: string; submission: string }
type Data = { detail: ReviewDetail; source: Source | null; task: LecturerAssignmentDetail }

export function ApiReview({ token, assignment, submission }: Props) {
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
    void Promise.all([
      getReview(token, assignment, submission),
      getSource(token, assignment, submission).catch(() => null),
      getAssignment(token, assignment),
    ]).then(([detail, source, task]) => {
      if (active) setData({ detail, source, task })
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : 'Review unavailable.')
    })
    return () => { active = false }
  }, [token, assignment, submission, revision])

  useEffect(() => {
    if (data && window.location.hash === '#jobs') document.getElementById('jobs')?.scrollIntoView()
  }, [data])

  if (error) return <FeedbackState kind="error" title="Review unavailable" message={error}
    action={{ label: 'Try again', onClick: reload }} />
  if (!data) return <FeedbackState kind="loading" title="Loading review" message="Fetching submission and evidence." />

  const { task, detail, source } = data
  const { evaluation, sandbox, similarity, jobs } = detail
  const highRisk = similarity?.risk_level.toLowerCase() === 'high'
  return (
    <>
      <PageHeader title="Submission review" eyebrow={task.assignment.title}
        description={detail.student_code + ' · ' + detail.display_name}
        action={<Link className="button button-secondary" to={'/lecturer/gradebook?assignment=' + assignment}>Gradebook</Link>} />
      {detail.provenance?.source_mode === 'MOCK' && <p className="mock-data-notice">Mock data · Synthetic assessment evidence. Publication writes to the backend.</p>}
      <div className="review-grid">
        <section className="review-main-column">
          <Panel title="Test results" description={detail.submission.original_filename}>
            {sandbox ? <strong>{sandbox.verdict} · {sandbox.passed_count}/{sandbox.total_count} passed</strong>
              : <p>No test summary available yet.</p>}
          </Panel>
          <Evidence similarity={similarity} source={source} />
          <div id="jobs" />
          <Panel title="Processing jobs" description="Submission status only. Recovery is unavailable."
            action={<button type="button" className="button button-secondary" onClick={reload}>Refresh</button>}>
            {!jobs.length && <p>No jobs recorded.</p>}
            {jobs.map(job => <div className="detail-pair" key={job.id}>
              <span>{job.stage} · generation {job.generation}</span><strong>{job.state}</strong>
            </div>)}
            {detail.assessment_blocker && <p role="alert">Assessment blocked · {detail.assessment_blocker.code}</p>}
          </Panel>
        </section>
        <aside className="review-side-column">
          {!evaluation ? <FeedbackState kind="empty" title="No assessment yet" message="Refresh when processing finishes." /> : <>
            <Panel title="AI assessment" description={evaluation.publication_status.replaceAll('_', ' ')}>
              <div className="review-ai-score"><span>AI score</span><strong>{evaluation.ai_score} / 10</strong></div>
              {evaluation.criterion_scores.map(item => (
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
            <Panel title="Viva questions" description="Expected answers are visible to the lecturer only.">
              {!evaluation.viva_questions.length && <p>No questions available.</p>}
              {evaluation.viva_questions.map((item, index) => (
                <article className="review-test-card" key={index}>
                  <strong>{item.question}</strong>
                  <p>Expected answer · {item.expected_answer}</p>
                  {item.evidence_lines.length > 0 && <p>Lines {item.evidence_lines.map(r => r.from_line + '–' + r.to_line).join(', ')}</p>}
                </article>
              ))}
            </Panel>
            {evaluation.publication_status === 'PUBLISHED' ? (
              <Panel title="Published result" description={evaluation.review_event?.decision}>
                <strong>Final score {evaluation.final_score} / 10</strong>
                <p className="body-copy">{evaluation.review_event?.reason}</p>
              </Panel>
            ) : evaluation.publication_status === 'PENDING_REVIEW' && !detail.assessment_blocker && source && (
              <PublishForm token={token} assignment={assignment} submission={submission}
                evaluation={evaluation} highRisk={highRisk} reload={reload} />
            )}
          </>}
        </aside>
      </div>
    </>
  )
}
