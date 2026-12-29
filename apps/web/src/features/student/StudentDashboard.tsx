import { useLanguage } from '../../i18n/LanguageProvider.tsx'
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
  const { ui } = useLanguage()
  const work = useStudentWork()
  const { rows, items, now } = work
  const { todo, recent, processing, unavailable, issues } = overview(rows, now)
  const confirmed = rows.length > unavailable.length
  const firstRead = work.busy && !rows.length
  return <>
    <PageHeader eyebrow={ui('Student workspace')} title={ui('Overview')} description={ui('Check deadlines, track submissions and see published grades.')}
      action={<div className="dashboard-actions"><Link to="/student/assignments" className="button button-secondary">{ui('My assignments')}</Link>
        <Link to="/student/join" className="button button-primary">{ui('Join assignment')}</Link></div>} />
    {!work.token ? <FeedbackState kind="empty" title={ui('Backend sign-in required')} message={ui('Sign in with a Student account to see your assignments.')} />
      : work.error ? <FeedbackState kind="error" title={ui('Overview unavailable')} message={ui(work.error)} action={{ label: ui('Try again'), onClick: work.refresh }} />
      : work.loading || firstRead ? <FeedbackState kind="loading" title={ui('Loading overview')} message={ui('Checking submissions and deadlines.')} />
      : !items.length ? <FeedbackState kind="empty" title={ui('No assignments yet')} message={ui('Use a join code from your lecturer to get started.')} />
      : <>
        <WorkCoverage work={work} />
        <div className="metric-grid metric-grid-four">
          <MetricCard label={ui('Assignments')} value={items.length} detail={ui('All joined assignments')} />
          <MetricCard label={ui('To submit')} value={confirmed ? todo.length : '—'} detail={ui('Confirmed open work')} tone="warning" />
          <MetricCard label={ui('Processing')} value={confirmed ? processing.length : '—'} detail={ui('Includes pending reviews')} />
          <MetricCard label={ui('Published')} value={confirmed ? recent.length : '—'} detail={ui('Confirmed results')} tone="accent" />
        </div>
        {!confirmed && <p role="status">{ui('Submission statuses are unavailable. Retry below to check deadlines and results.')}</p>}
        <div className="overview-grid">
          <Panel title={ui('Needs your attention')} description={ui('Upcoming deadlines and submission issues')}>
            {[...issues, ...unavailable].map(row => <div key={row.assignment.id} className="overview-row">
              <strong>{row.assignment.title}</strong>
              <StatusBadge tone="danger">{row.submissionError ? ui('Status unavailable') : ui('Processing issue')}</StatusBadge>
              <WorkAction work={work} row={row} />
            </div>)}
            {todo.slice(0, 5).map(row => {
              const item = row.assignment
              const left = Date.parse(item.deadline_at ?? '') - now
              return <div className="overview-row" key={item.id}>
                <strong><Link to={'/student/assignments/' + encodeURIComponent(item.id)}>{item.title}</Link>
                  <span className="table-subtext">{item.language === 'cpp' ? 'C++' : 'Python'}{item.deadline_at && ' · ' + formatDateTime(item.deadline_at)}</span>
                </strong>
                <StatusBadge tone={left < 86400000 ? 'danger' : left <= 259200000 ? 'pending' : 'neutral'}>{ui(remaining(item.deadline_at, now))}</StatusBadge>
                <WorkAction work={work} row={row} />
              </div>
            })}
            {!todo.length && !issues.length && !unavailable.length && <p className="body-copy">{ui('No action needed for the assignments checked.')}</p>}
            {todo.length > 5 && <Link className="text-link" to="/student/assignments">{ui('View all assignments')}</Link>}
          </Panel>
          <Panel title={ui('Recent results')} description={ui('Latest published grades among checked assignments')} action={<Link className="text-link" to="/student/results">{ui('My results')}</Link>}>
            {recent.slice(0, 5).map(row => <Link className="overview-row" key={row.assignment.id} to={'/student/assignments/' + encodeURIComponent(row.assignment.id) + '/result'}>
              <strong>{row.assignment.title}</strong><span>{row.submission?.result ? formatScore(row.submission.result.final_score) + ' / 10' : ui('View result')}</span>
            </Link>)}
            {confirmed && !recent.length && <p className="body-copy">{ui('No published results among confirmed submissions.')}</p>}
          </Panel>
        </div>
        <Panel title={ui('Submission progress')} description={ui('Open a submission for its latest status.')}>
          {processing.slice(0, 5).map(row => <article key={row.assignment.id}>
            <div className="overview-row"><strong>{row.assignment.title}</strong>
              <StatusBadge tone="pending">{ui(submissionStatusLabel(row.submission!.processing_status))}</StatusBadge>
              <WorkAction work={work} row={row} />
            </div>
            <SubmissionProgress status={row.submission!.processing_status} deadline={row.assignment.deadline_at} />
          </article>)}
          {confirmed && !processing.length && <p className="body-copy">{ui('No active assessments among confirmed submissions.')}</p>}
          {processing.length > 5 && <Link className="text-link" to="/student/results">{ui('View all results')}</Link>}
        </Panel>
      </>}
  </>
}
