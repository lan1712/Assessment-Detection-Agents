import { formatDateTime } from '../../../shared/display.ts'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Panel } from '../../../shared/components/Panel.tsx'
import { RefreshStatus } from '../../../shared/components/RefreshStatus.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { usePolling } from '../../../shared/usePolling.ts'
import type { AssignmentSummary } from '../assignments/assignment.types.ts'
import { countdown } from '../assignments/assignmentProgress.ts'
import { gradebook } from '../gradebook/gradebook.api.ts'
import { reviewOverview, selectedAssignment, upcoming } from './overview.ts'

type ReviewProps = { assignment: AssignmentSummary; token: string }

function ReviewQueue({ assignment, token }: ReviewProps) {
  const [stats, setStats] = useState<ReturnType<typeof reviewOverview> | null>(null)
  const id = encodeURIComponent(assignment.id)
  const delay = stats && assignment.status === 'COMPLETED' ? null : 30000
  const polling = usePolling(token, assignment.id, delay,
    async signal => reviewOverview(await gradebook(token, assignment.id, assignment.title, signal)), setStats)
  useEffect(() => { polling.refresh() }, [token, assignment.id])

  return <>
    <div className="overview-tools">
      <div className="evidence-links">
        <Link className="text-link" to={'/lecturer/gradebook?assignment=' + id}>Gradebook</Link>
        <Link className="text-link" to={'/lecturer/similarity-viva?assignment=' + id}>Similarity &amp; Viva</Link>
      </div>
      <RefreshStatus {...polling} compact />
    </div>
    {!stats ? <p className="body-copy" role="status">{['idle', 'refreshing'].includes(polling.state)
      ? 'Loading submissions…' : 'Submission counts unavailable. Refresh to retry.'}</p> : <>
      <dl className="overview-counts">
        <div><dt>Submitted</dt><dd>{stats.total}</dd></div>
        <div><dt>Pending review</dt><dd>{stats.review}</dd></div>
        <div><dt>High risk</dt><dd>{stats.high}</dd></div>
        <div><dt>Published</dt><dd>{stats.published}</dd></div>
      </dl>
      <h3 className="assignment-section-heading">Needs attention ({stats.actions.length})</h3>
      {!stats.actions.length && <p className="body-copy">{stats.total ? 'No pending reviews or blocked submissions.' : 'No submissions yet.'}</p>}
      {stats.actions.slice(0, 5).map(row => <div className="overview-row" key={row.id}>
        <strong>{row.learner}</strong>
        {row.mockEvidence && <StatusBadge tone="info">Mock data</StatusBadge>}
        {row.risk === 'High' && <StatusBadge tone="danger">High risk</StatusBadge>}
        {row.blocked && <StatusBadge tone="pending">Blocked</StatusBadge>}
        <Link className="text-link" to={'/lecturer/assignments/' + id + '/submissions/' + encodeURIComponent(row.id) + (row.blocked ? '#jobs' : '')}>
          {row.blocked ? 'View jobs' : 'Review'}
        </Link>
      </div>)}
      {stats.actions.length > 5 && <Link className="text-link" to={'/lecturer/gradebook?assignment=' + id}>View all submissions →</Link>}
    </>}
  </>
}

export function ReviewOverview({ assignments, token }: { assignments: AssignmentSummary[]; token: string }) {
  const [params, setParams] = useSearchParams()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  const choices = assignments.filter(item => item.status !== 'DRAFT')
  const selected = selectedAssignment(choices, params.get('assignment'))
  const deadlines = upcoming(choices, now)
  return <div className="overview-grid">
    <Panel title="Submission overview" description="Counts and reviews for the selected assignment only.">
      {!choices.length ? <p className="body-copy">Open an assignment to track submissions here.</p> : <>
        <label className="field">Assignment
          <select value={selected?.id ?? ''} onChange={event => setParams({ assignment: event.target.value }, { replace: true })}>
            {!selected && <option value="" disabled>Choose an available assignment</option>}
            {choices.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        {selected && <ReviewQueue key={selected.id} assignment={selected} token={token} />}
      </>}
    </Panel>
    <Panel title="Upcoming deadlines" description="Next three open assignments">
      {!deadlines.length && <p className="body-copy">No upcoming deadlines.</p>}
      {deadlines.map(item => <Link key={item.id} className="overview-deadline" to={'/lecturer/assignments/' + encodeURIComponent(item.id)}>
        <strong>{item.title}</strong>
        <time dateTime={item.deadline_at!}>{formatDateTime(item.deadline_at!)}</time>
        <span>{countdown(item.deadline_at, now)}</span>
      </Link>)}
    </Panel>
  </div>
}
