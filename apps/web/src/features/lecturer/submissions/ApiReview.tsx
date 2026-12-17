import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { getSource, type Source } from '../../../shared/api/source.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { getAssignment } from '../assignments/assignment.api.ts'
import type { LecturerAssignmentDetail } from '../assignments/assignment.types.ts'
import { Evidence } from './Evidence.tsx'
import { LockedPublication, PublishForm } from './PublishForm.tsx'
import { getReview, validScore, type ReviewDetail } from './review.api.ts'
import { reviewDelay } from '../lecturerPresentation.ts'
import { usePolling } from '../../../shared/usePolling.ts'
import { RefreshStatus } from '../../../shared/components/RefreshStatus.tsx'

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
  useEffect(() => {
    if (ready && window.location.hash === '#jobs') document.getElementById('jobs')?.scrollIntoView()
  }, [ready])

  const delay = data ? reviewDelay(data.detail) : null
  const polling = usePolling(token, ready ? submission : undefined, delay,
    signal => getReview(token, assignment, submission, signal),
    detail => setData(current => current && { ...current, detail }))

  if (!data) return <>
    {error ? <FeedbackState kind="error" title="Review unavailable" message={error}
      action={{ label: 'Try again', onClick: reload }} /> :
      <FeedbackState kind="loading" title="Loading review" message="Fetching submission and evidence." />}
    <LockedPublication message={error ? 'Retry loading the review before publishing.' : 'Checking the latest score and review decision…'} />
  </>

  const { task, detail, source } = data
  const { evaluation, sandbox, similarity, jobs } = detail
  const questions = Array.isArray(evaluation?.viva_questions) ? evaluation.viva_questions : []
  return (
    <>
      <PageHeader title="Submission review" eyebrow={task.assignment.title}
        description={detail.student_code + ' · ' + detail.display_name}
        action={<><Link className="button button-secondary" to={'/lecturer/gradebook?assignment=' + assignment}>Gradebook</Link>
          <a className="button button-secondary" href="#grading">Review and publish</a></>} />
      {detail.provenance?.source_mode === 'MOCK' && <p className="mock-data-notice">Mock data · Synthetic assessment evidence. Publication writes to the backend.</p>}
      <div className="review-grid">
        <section className="review-main-column">
          <Panel title="Test results" description={detail.submission.original_filename}>
            {sandbox ? <strong>{sandbox.verdict} · {sandbox.passed_count}/{sandbox.total_count} passed</strong>
              : <p>No test summary available yet.</p>}
          </Panel>
          <Evidence similarity={similarity} source={source} jobs={jobs} blocker={detail.assessment_blocker?.code} />
          <div id="jobs" />
          <Panel title="Processing jobs" description="Submission status only. Recovery is unavailable."
            action={source ? <RefreshStatus {...polling} /> :
              <button type="button" className="button button-secondary" onClick={reload}>Reload source</button>}>
            {!jobs.length && <p>No jobs recorded.</p>}
            {jobs.map(job => <div className="detail-pair" key={job.id}>
              <span>{job.stage} · generation {job.generation}</span><strong>{job.state}</strong>
            </div>)}
            {detail.assessment_blocker && <p role="alert">Assessment blocked · {detail.assessment_blocker.code}</p>}
          </Panel>
        </section>
        <aside className="review-side-column">
          <div id="grading" tabIndex={-1}>
            <PublishForm key={JSON.stringify([evaluation?.evaluation_id, evaluation?.ai_score])}
              token={token} assignment={assignment} submission={submission}
              evaluation={evaluation} similarity={similarity} source={source} blocker={detail.assessment_blocker}
              waitingMessage={!evaluation && delay === null ? 'Processing failed. Check Processing jobs for details.' : undefined}
              refreshState={polling.state} reload={reload} />
          </div>
          {evaluation && <>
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
            <Panel title="Viva questions" description="Expected answers are visible to the lecturer only.">
              {!questions.length && <p>No questions available.</p>}
              {questions.map((item, index) => item && (
                <article className="review-test-card" key={index}>
                  <strong>{item.question}</strong>
                  <p>Expected answer · {item.expected_answer}</p>
                  {Array.isArray(item.evidence_lines) && item.evidence_lines.length > 0 && <p>Lines {item.evidence_lines.map(r => r?.from_line + '–' + r?.to_line).join(', ')}</p>}
                </article>
              ))}
            </Panel>
          </>}
        </aside>
      </div>
    </>
  )
}
