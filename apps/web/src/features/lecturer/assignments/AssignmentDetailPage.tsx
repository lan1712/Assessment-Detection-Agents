import { formatDateTime } from '../../../shared/display.ts'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { useAuth } from '../../auth/useAuth.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { assignmentTone } from '../lecturerPresentation.ts'
import { getAssignment } from './assignment.api.ts'
import { AssessmentProgress } from './AssessmentProgress.tsx'
import type { AssignmentStatus, LecturerAssignmentDetail } from './assignment.types.ts'

function statusLabel(status: AssignmentStatus): string {
  return status.charAt(0) + status.slice(1).toLowerCase()
}

export function AssignmentDetailPage() {
  const { assignmentId = '' } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { mode, accessToken } = useAuth()
  const [detail, setDetail] = useState<LecturerAssignmentDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (mode !== 'api' || !accessToken) {
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    void getAssignment(accessToken, assignmentId, controller.signal).then(value => {
      if (value.assignment.id !== assignmentId) throw new Error('Unexpected assignment in response.')
      if (!controller.signal.aborted) setDetail(value)
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load this assignment.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [accessToken, assignmentId, mode])

  if (mode !== 'api' || !accessToken) return <><PageHeader eyebrow="Lecturer workspace" title="Assignment details" /><FeedbackState kind="error" title="Backend sign-in required" message="Sign in with a Lecturer account using the backend API." /></>
  if (loading || (!error && detail && detail.assignment.id !== assignmentId)) return <><PageHeader eyebrow="Lecturer workspace" title="Assignment details" /><FeedbackState kind="loading" title="Loading assignment" message="Fetching assignment details from the backend." /></>
  if (error || !detail) return <><PageHeader eyebrow="Lecturer workspace" title="Assignment details" /><FeedbackState kind="error" title="Assignment could not be loaded" message={error ?? 'Assignment data was empty.'} action={{ label: 'Back to assignments', onClick: () => navigate({ pathname: '/lecturer/assignments', search: location.state?.listSearch ?? '' }, { state: { listKey: location.state?.listKey } }) }} /></>

  return <AssignmentDetailContent key={assignmentId} detail={detail} token={accessToken} onDetail={setDetail} />
}

export function AssignmentDetailContent({ detail, token, onDetail }: {
  detail: LecturerAssignmentDetail; token: string; onDetail: (detail: LecturerAssignmentDetail) => void
}) {
  const location = useLocation()
  const { assignment } = detail
  const query = '?assignment=' + encodeURIComponent(assignment.id)
  return <>
    <PageHeader eyebrow={`${assignment.language === 'cpp' ? 'C++' : 'Python'} assignment`} title={assignment.title} description="Assignment content and evaluation configuration from the backend." action={<StatusBadge tone={assignmentTone(assignment.status)}>{statusLabel(assignment.status)}</StatusBadge>} />
    <div className="assignment-detail-actions">
      {assignment.status !== 'DRAFT' && <>
        <Link className="button button-primary" to={'/lecturer/gradebook' + query}>View gradebook</Link>
        <Link className="button button-secondary" to={'/lecturer/similarity-viva' + query}>Similarity &amp; Viva</Link>
        <Link className="button button-secondary" to={'/lecturer/jobs' + query}>Job monitoring</Link>
      </>}
      {assignment.status === 'DRAFT' && <Link className="button button-primary" to={`/lecturer/assignments/${assignment.id}/edit`}>Continue editing draft</Link>}
      <Link className="button button-secondary" state={{ listKey: location.state?.listKey }}
        to={{ pathname: '/lecturer/assignments', search: location.state?.listSearch ?? '' }}>Back to assignments</Link>
    </div>
    {assignment.status !== 'DRAFT' && <AssessmentProgress assignment={assignment} token={token} onDetail={onDetail} />}
    <div className="assignment-detail-grid">
      <div>
        <Panel title="Overview" description="Saved assignment settings">
          <p className="body-copy assignment-statement">{detail.statement}</p>
          {detail.template_code && <><h3 className="assignment-section-heading">Starter code</h3><pre className="code-block"><code>{detail.template_code}</code></pre></>}
          <div className="assignment-detail-metadata"><span>Language<strong>{assignment.language === 'cpp' ? 'C++' : 'Python'}</strong></span><span>Deadline<strong>{assignment.deadline_at ? formatDateTime(assignment.deadline_at) : 'Not set'}</strong></span><span>Status<strong>{statusLabel(assignment.status)}</strong></span></div>
        </Panel>
        <Panel title="Test cases" description="Lecturer view includes both public and hidden cases">
          {detail.test_cases.length ? <div className="assignment-test-list">{detail.test_cases.map((testCase, index) => <article className="assignment-test-card" key={`${index}-${testCase.input_text}`}><header><strong>Test case {index + 1}</strong><StatusBadge tone={testCase.is_public ? 'info' : 'neutral'}>{testCase.is_public ? 'Visible to students' : 'Hidden'}</StatusBadge></header><div><span>Input</span><pre>{testCase.input_text || '(empty)'}</pre></div><div><span>Expected output</span><pre>{testCase.expected_output || '(empty)'}</pre></div></article>)}</div> : <FeedbackState kind="empty" title="No test cases configured" message="This assignment does not have test cases yet." />}
        </Panel>
      </div>
      <aside>
        <Panel title="Rubric" description="Evaluation criteria configured for this assignment">
          {detail.rubric.length ? <ul className="check-list assignment-rubric-list">{detail.rubric.map(item => <li key={item.criterion_key}><span><strong>{item.label}</strong>{item.description && <small>{item.description}</small>}</span><strong>{item.max_score} pts</strong></li>)}</ul> : <FeedbackState kind="empty" title="No rubric configured" message="This assignment does not have a rubric yet." />}
        </Panel>
        <Panel title="Available actions" description="Actions are limited to operations supported by the backend.">
          {assignment.status === 'DRAFT' ? <p className="body-copy">Continue editing this draft, then review its test cases and rubric before opening it.</p> : <p className="body-copy">This assignment is read-only in this view. Join code rotation, deadline changes, and grading controls are not available here.</p>}
        </Panel>
      </aside>
    </div>
  </>
}
