import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { formatDateTime, formatScore } from '../../../shared/display.ts'
import { checkedSubmission, refreshKnownSubmission } from '../submissions/submission.api.ts'
import { submissionDelay, submissionStatusLabel } from '../submissions/submissionPresentation.ts'
import { SubmissionProgress } from '../submissions/SubmissionProgress.tsx'
import type { StudentSubmissionView } from '../submissions/submission.types.ts'
import { canSubmit, remaining } from '../studentOverview.ts'
import { usePolling } from '../../../shared/usePolling.ts'
import { RefreshStatus } from '../../../shared/components/RefreshStatus.tsx'
import { useBeforeDeadline } from '../../../shared/useBeforeDeadline.ts'
import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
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
  return <AssignmentWorkspace key={assignmentId} assignmentId={assignmentId} />
}

function AssignmentWorkspace({ assignmentId }: { assignmentId: string }) {
  const { ui } = useLanguage()
  const [revision, retry] = useState(0)
  const { mode, accessToken } = useAuth()
  const [detail, setDetail] = useState<StudentAssignmentDetail | null>(null)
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
      if (value.assignment.id !== assignmentId) throw new Error('Assignment unavailable.')
      if (!controller.signal.aborted) setDetail(value)
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load this assignment.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [accessToken, assignmentId, mode, revision])

  if (mode !== 'api' || !accessToken) return <FeedbackState kind="error" title={ui('Backend sign-in required')} message={ui('Sign in with a Student account using the backend API.')} />
  if (loading) return <FeedbackState kind="loading" title={ui('Loading assignment')} message={ui('Fetching assignment details from the backend.')} />
  if (error || !detail) return <FeedbackState kind="error" title={ui('Assignment could not be loaded')} message={error ?? ui('Assignment data was empty.')} action={{ label: ui('Try again'), onClick: () => retry(n => n + 1) }} />

  return <AssignmentDetailContent detail={detail} status={<CurrentSubmission assignment={detail.assignment} token={accessToken} />} />
}

export function AssignmentDetailContent({ detail, status }: { detail: StudentAssignmentDetail; status?: React.ReactNode }) {
  const { ui } = useLanguage()
  const { assignment } = detail
  const location = useLocation()
  const publicTests = detail.test_cases.filter(item => item.is_public)
  return <>
    <PageHeader eyebrow={`${assignment.language === 'cpp' ? 'C++' : 'Python'} assignment`} title={assignment.title} description={ui('Review the instructions and public examples.')} action={<StatusBadge tone={assignmentTone(assignment.status)}>{ui(formatStatus(assignment.status))}</StatusBadge>} />
    <div className="detail-grid">
      <div>
        <Panel title={ui('Problem statement')} description={ui('Assignment instructions')}><p className="body-copy assignment-statement">{detail.statement}</p>
          {publicTests.length > 0 && <div className="example-list">{publicTests.map((example, index) => <div className="example-card" key={`${index}-${example.input_text}`}><span className="example-number">{ui('Example')} {index + 1}</span><div><span>{ui('Input')}</span><code>{example.input_text || ui('(empty)')}</code></div><div><span>{ui('Expected output')}</span><code>{example.expected_output || ui('(empty)')}</code></div></div>)}</div>}
        </Panel>
        {detail.template_code && <Panel title={ui('Starter code')} description={ui('Provided by your lecturer')}><pre className="code-block"><code>{detail.template_code}</code></pre></Panel>}
      </div>
      <aside className="detail-aside">
        <Panel title={ui('Assignment details')} className="submission-panel">
          <div className="detail-pair"><span>{ui('Status')}</span><strong>{ui(formatStatus(assignment.status))}</strong></div>
          <div className="detail-pair"><span>{ui('Due date')}</span><strong>{assignment.deadline_at ? formatDateTime(assignment.deadline_at) : ui('No deadline')}</strong></div>
          <div className="detail-pair"><span>{ui('Language')}</span><strong>{assignment.language === 'cpp' ? 'C++' : 'Python'}</strong></div>
          {status}
          <Link className="button button-secondary button-full" state={{ listKey: location.state?.listKey }}
            to={{ pathname: '/student/assignments', search: location.state?.listSearch ?? '' }}>{ui('Back to my assignments')}</Link>
        </Panel>
        <Panel title={ui('Rubric')} description={ui('Criteria configured by your lecturer')}>
          {detail.rubric.length ? <ul className="check-list">{detail.rubric.map(item => <li key={item.criterion_key}>{item.label} <strong>{item.max_score}</strong></li>)}</ul> : <p className="body-copy">{ui('No rubric details are available.')}</p>}
        </Panel>
      </aside>
    </div>
  </>
}

type Assignment = StudentAssignmentDetail['assignment']

function CurrentSubmission({ assignment, token }: { assignment: Assignment; token: string }) {
  const { ui } = useLanguage()
  const { user } = useAuth()
  const [view, setView] = useState<StudentSubmissionView | null>()
  const [error, setError] = useState<string | null>(null)
  const [revision, retry] = useState(0)
  const [now, setNow] = useState(Date.now)
  const id = assignment.id
  const beforeDeadline = useBeforeDeadline(assignment.deadline_at)
  useEffect(() => {
    const controller = new AbortController()
    const timer = setInterval(() => setNow(Date.now()), 30000)
    setError(null)
    setView(undefined)
    void checkedSubmission(token, id, controller.signal, user?.id).then(value => {
      if (!controller.signal.aborted) setView(value)
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Submission status unavailable.')
    })
    return () => { controller.abort(); clearInterval(timer) }
  }, [token, id, revision, user?.id, assignment.deadline_at])
  const polling = usePolling(token, view?.submission.id, submissionDelay(view?.processing_status),
    signal => refreshKnownSubmission(token, id, view!.submission.id, signal), setView)
  if (view === undefined && !error) return <p role="status">{ui('Checking submission status…')}</p>
  return <>
    <SubmissionAction assignment={assignment} now={beforeDeadline ? now : Date.now()} submission={view ?? null} error={error} retry={() => retry(n => n + 1)} />
    {view && view.processing_status !== 'PUBLISHED' && <RefreshStatus {...polling} />}
  </>
}

export function SubmissionAction({ assignment, now, submission, error, retry }: {
  assignment: Assignment; now: number; submission: StudentSubmissionView | null; error: string | null; retry: () => void
}) {
  const { ui } = useLanguage()
  const id = encodeURIComponent(assignment.id)
  const status = submission?.processing_status
  const receipt = submission?.submission
  return <>
    {assignment.deadline_at && <p className="body-copy">{ui(remaining(assignment.deadline_at, now))}</p>}
    {error ? <FeedbackState kind="error" title={ui('Status unavailable')} message={ui(error)} action={{ label: ui('Retry'), onClick: retry }} />
      : !submission ? canSubmit(assignment, now)
        ? <Link className="button button-primary button-full" to={'/student/submit/' + id}>{ui('Submit solution')}</Link>
        : <p role="status">{ui('Submission closed')}</p>
      : status && receipt && <>
        <strong>{ui(submissionStatusLabel(status))}</strong>
        <p className="body-copy student-receipt">{receipt.original_filename} · {formatDateTime(receipt.accepted_at)}</p>
        <SubmissionProgress status={status} deadline={assignment.deadline_at} />
        {status === 'PUBLISHED' && submission.result && <div className="detail-pair"><span>{ui('Final score')}</span><strong>{formatScore(submission.result.final_score)} / 10</strong></div>}
        <Link className="button button-primary button-full" to={status === 'ACCEPTED' ? '/student/submit/' + id : '/student/assignments/' + id + '/result'}>
          {status === 'ACCEPTED' ? ui('View submission') : status === 'PUBLISHED' ? ui('View result')
            : status === 'PENDING_REVIEW' || status === 'PROCESSING_ERROR' ? ui('View status') : ui('Track progress')}
        </Link>
      </>}
  </>
}
