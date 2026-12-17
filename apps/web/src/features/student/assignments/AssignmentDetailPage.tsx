import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '../../auth/useAuth.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { getAssignment } from './assignment.api.ts'
import type { StudentAssignmentDetail } from './assignment.types.ts'
import { assignmentTone } from './assignmentPresentation.ts'

function formatStatus(status: string): string {
  return status.charAt(0) + status.slice(1).toLowerCase()
}

export function AssignmentDetailPage() {
  const { assignmentId = '' } = useParams()
  const navigate = useNavigate()
  const { mode, accessToken } = useAuth()
  const [detail, setDetail] = useState<StudentAssignmentDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (mode !== 'api' || !accessToken) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    void getAssignment(accessToken, assignmentId).then(value => {
      if (!cancelled) setDetail(value)
    }).catch(cause => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'Could not load this assignment.')
    }).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [accessToken, assignmentId, mode])

  if (mode !== 'api' || !accessToken) return <FeedbackState kind="error" title="Backend sign-in required" message="Sign in with a Student account using the backend API." />
  if (loading) return <FeedbackState kind="loading" title="Loading assignment" message="Fetching assignment details from the backend." />
  if (error || !detail) return <FeedbackState kind="error" title="Assignment could not be loaded" message={error ?? 'Assignment data was empty.'} action={{ label: 'Back to my assignments', onClick: () => navigate('/student/assignments') }} />

  return <AssignmentDetailContent detail={detail} />
}

export function AssignmentDetailContent({ detail }: { detail: StudentAssignmentDetail }) {
  const { assignment } = detail
  const publicTests = detail.test_cases.filter(item => item.is_public)
  return <>
    <PageHeader eyebrow={`${assignment.language === 'cpp' ? 'C++' : 'Python'} assignment`} title={assignment.title} description="Review the instructions and public examples." action={<StatusBadge tone={assignmentTone(assignment.status)}>{formatStatus(assignment.status)}</StatusBadge>} />
    <div className="detail-grid">
      <div>
        <Panel title="Problem statement" description="Assignment instructions"><p className="body-copy assignment-statement">{detail.statement}</p>
          {publicTests.length > 0 && <div className="example-list">{publicTests.map((example, index) => <div className="example-card" key={`${index}-${example.input_text}`}><span className="example-number">Example {index + 1}</span><div><span>Input</span><code>{example.input_text || '(empty)'}</code></div><div><span>Expected output</span><code>{example.expected_output || '(empty)'}</code></div></div>)}</div>}
        </Panel>
        {detail.template_code && <Panel title="Starter code" description="Provided by your lecturer"><pre className="code-block"><code>{detail.template_code}</code></pre></Panel>}
      </div>
      <aside className="detail-aside">
        <Panel title="Assignment details" className="submission-panel">
          <div className="detail-pair"><span>Status</span><strong>{formatStatus(assignment.status)}</strong></div>
          <div className="detail-pair"><span>Due date</span><strong>{assignment.deadline_at ? new Date(assignment.deadline_at).toLocaleString() : 'No deadline'}</strong></div>
          <div className="detail-pair"><span>Language</span><strong>{assignment.language === 'cpp' ? 'C++' : 'Python'}</strong></div>
          {assignment.status === 'OPEN' && <Link className="button button-primary button-full" to={`/student/submit/${assignment.id}`}>Submit solution</Link>}
          <Link className="button button-secondary button-full" to={`/student/assignments/${assignment.id}/result`}>View my result</Link>
          <Link className="button button-secondary button-full" to="/student/assignments">Back to my assignments</Link>
        </Panel>
        <Panel title="Rubric" description="Criteria configured by your lecturer">
          {detail.rubric.length ? <ul className="check-list">{detail.rubric.map(item => <li key={item.criterion_key}>{item.label} <strong>{item.max_score}</strong></li>)}</ul> : <p className="body-copy">No rubric details are available.</p>}
        </Panel>
      </aside>
    </div>
  </>
}
