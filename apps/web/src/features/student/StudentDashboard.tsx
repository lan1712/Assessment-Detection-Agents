import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/useAuth.ts'
import { listAllAssignments } from './assignments/assignment.api.ts'
import { upcomingAssignments } from './assignments/assignmentPresentation.ts'
import type { StudentAssignmentSummary } from './assignments/assignment.types.ts'
import { PageHeader } from '../../shared/components/PageHeader.tsx'
import { Panel } from '../../shared/components/Panel.tsx'
import { FeedbackState } from '../../shared/components/FeedbackState.tsx'

export function StudentDashboard() {
  const { mode, accessToken } = useAuth()
  const [rows, setRows] = useState<StudentAssignmentSummary[] | null>(null)
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState(0)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (mode !== 'api' || !accessToken) return
    const controller = new AbortController()
    const { signal } = controller
    setError(false)
    void listAllAssignments(accessToken, signal).then(items => {
      if (!signal.aborted) setRows(items)
    }).catch(() => { if (!signal.aborted) setError(true) })
    const clock = setInterval(() => setNow(Date.now()), 60000)
    return () => { controller.abort(); clearInterval(clock) }
  }, [accessToken, mode, revision])

  const upcoming = upcomingAssignments(rows ?? [], now)
  const grading = rows?.filter(item => item.status === 'GRADING').length ?? 0
  return <>
    <PageHeader eyebrow="Student workspace" title="Overview" action={
      <Link to="/student/join" className="button button-primary">Join assignment</Link>} />
    {mode !== 'api' || !accessToken
      ? <FeedbackState kind="empty" title="Backend sign-in required" message="Sign in with a Student account to see your assignments." />
      : error ? <FeedbackState kind="error" title="Overview unavailable" message="Could not load your assignments."
          action={{ label: 'Try again', onClick: () => setRevision(value => value + 1) }} />
      : !rows ? <FeedbackState kind="loading" title="Loading overview" message="Checking your deadlines." />
      : <>
        <Panel title="Upcoming deadlines" description="Open assignments, including any you’ve already submitted. Times are local."
          action={<Link className="text-link" to="/student/assignments">All assignments ({rows.length})</Link>}>
          {upcoming.length ? <ol className="deadline-list">{upcoming.slice(0, 5).map(item => {
            const date = new Date(item.deadline_at!)
            return <li key={item.id}>
              <Link to={'/student/assignments/' + encodeURIComponent(item.id)}>
                <span className="deadline-date">{date.toLocaleDateString('en', { month: 'short', day: 'numeric' })}</span>
                <span className="deadline-title">{item.title}<small>{item.language === 'cpp' ? 'C++' : 'Python'}</small></span>
                <time dateTime={item.deadline_at!}>{date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                <span aria-hidden="true">→</span>
              </Link>
            </li>
          })}</ol> : <FeedbackState kind="empty" title={rows.length ? 'No upcoming deadlines' : 'No assignments yet'}
            message={rows.length ? 'See all assignments for past deadlines and work without a due date.' : 'Use a join code from your lecturer to get started.'} />}
        </Panel>
        <Panel title="Submissions and scores" description={grading ? `Assignments being graded: ${grading}` : 'Check your submission status and published feedback.'}
          action={<Link to="/student/results" className="button button-secondary">My results</Link>}>
          <Link to="/student/submit" className="text-link">Submit a solution</Link>
        </Panel>
      </>}
  </>
}
