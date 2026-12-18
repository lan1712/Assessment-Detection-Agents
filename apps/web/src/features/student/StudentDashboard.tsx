import { formatDateTime, formatScore } from '../../shared/display.ts'
import { Link } from 'react-router'
import { PageHeader } from '../../shared/components/PageHeader.tsx'
import { Panel } from '../../shared/components/Panel.tsx'
import { MetricCard } from '../../shared/components/MetricCard.tsx'
import { StatusBadge } from '../../shared/components/StatusBadge.tsx'
import { FeedbackState } from '../../shared/components/FeedbackState.tsx'
import { WorkAction, WorkCoverage } from './WorkActions.tsx'
import { overview, remaining } from './studentOverview.ts'
import { useStudentWork } from './useStudentWork.ts'
import { SubmissionProgress } from './submissions/SubmissionProgress.tsx'
import { submissionStatusLabel } from './submissions/submissionPresentation.ts'

export function StudentDashboard() {
  const work = useStudentWork()
  const { rows, items, now } = work
  const { todo, recent, processing, unavailable, issues } = overview(rows, now)
  const confirmed = rows.length > unavailable.length
  const firstRead = work.busy && !rows.length
  return <>
    <PageHeader eyebrow="Student workspace" title="Overview" description="Check deadlines, track submissions and see published grades."
      action={<div className="dashboard-actions"><Link to="/student/assignments" className="button button-secondary">My assignments</Link>
        <Link to="/student/join" className="button button-primary">Join assignment</Link></div>} />
    {!work.token ? <FeedbackState kind="empty" title="Backend sign-in required" message="Sign in with a Student account to see your assignments." />
      : work.error ? <FeedbackState kind="error" title="Overview unavailable" message={work.error} action={{ label: 'Try again', onClick: work.refresh }} />
      : work.loading || firstRead ? <FeedbackState kind="loading" title="Loading overview" message="Checking submissions and deadlines." />
      : !items.length ? <FeedbackState kind="empty" title="No assignments yet" message="Use a join code from your lecturer to get started." />
      : <>
        <WorkCoverage work={work} />
        <div className="metric-grid metric-grid-four">
          <MetricCard label="Assignments" value={items.length} detail="All joined assignments" />
          <MetricCard label="To submit" value={confirmed ? todo.length : '—'} detail="Confirmed open work" tone="warning" />
          <MetricCard label="Processing" value={confirmed ? processing.length : '—'} detail="Includes pending reviews" />
          <MetricCard label="Published" value={confirmed ? recent.length : '—'} detail="Confirmed results" tone="accent" />
        </div>
        {!confirmed && <p role="status">Submission statuses are unavailable. Retry below to check deadlines and results.</p>}
        <div className="overview-grid">
          <Panel title="Needs your attention" description="Upcoming deadlines and submission issues">
            {[...issues, ...unavailable].map(row => <div key={row.assignment.id} className="overview-row">
              <strong>{row.assignment.title}</strong>
              <StatusBadge tone="danger">{row.submissionError ? 'Status unavailable' : 'Processing issue'}</StatusBadge>
              <WorkAction work={work} row={row} />
            </div>)}
            {todo.slice(0, 5).map(row => {
              const item = row.assignment
              const left = Date.parse(item.deadline_at ?? '') - now
              return <div className="overview-row" key={item.id}>
                <strong><Link to={'/student/assignments/' + encodeURIComponent(item.id)}>{item.title}</Link>
                  <span className="table-subtext">{item.language === 'cpp' ? 'C++' : 'Python'}{item.deadline_at && ' · ' + formatDateTime(item.deadline_at)}</span>
                </strong>
                <StatusBadge tone={left < 86400000 ? 'danger' : left <= 259200000 ? 'pending' : 'neutral'}>{remaining(item.deadline_at, now)}</StatusBadge>
                <WorkAction work={work} row={row} />
              </div>
            })}
            {!todo.length && !issues.length && !unavailable.length && <p className="body-copy">No action needed for the assignments checked.</p>}
            {todo.length > 5 && <Link className="text-link" to="/student/assignments">View all assignments</Link>}
          </Panel>
          <Panel title="Recent results" description="Latest published grades among checked assignments" action={<Link className="text-link" to="/student/results">My results</Link>}>
            {recent.slice(0, 5).map(row => <Link className="overview-row" key={row.assignment.id} to={'/student/assignments/' + encodeURIComponent(row.assignment.id) + '/result'}>
              <strong>{row.assignment.title}</strong><span>{row.submission?.result ? formatScore(row.submission.result.final_score) + ' / 10' : 'View result'}</span>
            </Link>)}
            {confirmed && !recent.length && <p className="body-copy">No published results among confirmed submissions.</p>}
          </Panel>
        </div>
        <Panel title="Submission progress" description="Open a submission for its latest status.">
          {processing.slice(0, 5).map(row => <article key={row.assignment.id}>
            <div className="overview-row"><strong>{row.assignment.title}</strong>
              <StatusBadge tone="pending">{submissionStatusLabel(row.submission!.processing_status)}</StatusBadge>
              <WorkAction work={work} row={row} />
            </div>
            <SubmissionProgress status={row.submission!.processing_status} deadline={row.assignment.deadline_at} />
          </article>)}
          {confirmed && !processing.length && <p className="body-copy">No active assessments among confirmed submissions.</p>}
          {processing.length > 5 && <Link className="text-link" to="/student/results">View all results</Link>}
        </Panel>
      </>}
  </>
}
