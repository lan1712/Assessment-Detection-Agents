import { formatDateTime } from '../../../shared/display.ts'
import { useEffect, useState } from 'react'
import { MetricCard } from '../../../shared/components/MetricCard.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { RefreshStatus } from '../../../shared/components/RefreshStatus.tsx'
import { usePolling } from '../../../shared/usePolling.ts'
import { gradebook } from '../gradebook/gradebook.api.ts'
import { countdown, summarize } from './assignmentProgress.ts'
import { getAssignment } from './assignment.api.ts'
import type { AssignmentSummary, LecturerAssignmentDetail } from './assignment.types.ts'

function Deadline({ assignment }: { assignment: AssignmentSummary }) {
  const [now, setNow] = useState(Date.now)
  const end = Date.parse(assignment.deadline_at ?? '')
  const open = assignment.status === 'OPEN'
  useEffect(() => {
    if (!open || !(end > now)) return
    const timer = setTimeout(() => setNow(Date.now()), Math.min(30000, end - now))
    return () => clearTimeout(timer)
  }, [end, now, open])
  return <div className="assignment-deadline">
    <strong>{open || end <= now ? countdown(assignment.deadline_at, now) : 'Submissions closed'}</strong>
    {Number.isFinite(end) && <time dateTime={assignment.deadline_at!}>{formatDateTime(end)}</time>}
    {open && end > now && <span>Similarity scanning is scheduled after the deadline. AI assessment requires test, code analysis and scan results.</span>}
    {open && end <= now && <span>The deadline has passed. Check Job monitoring for processing status.</span>}
  </div>
}

export function AssessmentProgress({ assignment, token, onDetail }: {
  assignment: AssignmentSummary; token: string; onDetail: (detail: LecturerAssignmentDetail) => void
}) {
  const [stats, setStats] = useState<ReturnType<typeof summarize> | null>(null)
  const delay = stats && assignment.status === 'COMPLETED' ? null : 30000
  const polling = usePolling(token, assignment.id, delay, async signal => {
    const rows = await gradebook(token, assignment.id, assignment.title, signal)
    const refreshStatus = assignment.status === 'GRADING' || assignment.status === 'CLOSED' ||
      (assignment.status === 'OPEN' && Date.parse(assignment.deadline_at ?? '') <= Date.now())
    const detail = refreshStatus ? await getAssignment(token, assignment.id, signal) : null
    if (detail && detail.assignment.id !== assignment.id) throw new Error('Unexpected assignment in response.')
    return { counts: summarize(rows), detail }
  }, ({ counts, detail }) => {
    setStats(counts)
    if (detail) onDetail(detail)
  })
  useEffect(() => { polling.refresh() }, [token, assignment.id])

  return <Panel title="Assessment progress" className="assessment-progress" action={<RefreshStatus {...polling} />}>
    <Deadline assignment={assignment} />
    {!stats ? <p className="body-copy" role="status">{polling.state === 'refreshing' || polling.state === 'idle'
      ? 'Loading submission counts…' : 'Submission counts unavailable. Refresh to retry.'}</p> : <>
      <div className="metric-grid metric-grid-four">
        <MetricCard label="Submitted" value={stats.total} />
        <MetricCard label="Awaiting assessment" value={stats.waiting} />
        <MetricCard label="Pending review" value={stats.review} tone="warning" />
        <MetricCard label="Published" value={stats.published} tone="accent" />
      </div>
      {stats.total === 0 ? <p className="body-copy">No submissions yet.</p> : <>
        <div className="assignment-milestones">
          {([['Similarity results', stats.scanned], ['AI scores', stats.assessed], ['Published grades', stats.published]] as const)
            .map(([label, count]) => <label key={label}>{label}<strong>{count} / {stats.total}</strong>
              <progress value={count} max={stats.total} />
            </label>)}
        </div>
        {stats.blocked > 0 && <p className="field-error">{stats.blocked} blocked. Check Job monitoring for details.</p>}
        {stats.review > 0 && <p className="body-copy">Review pending scores in Gradebook before students can see them.</p>}
      </>}
    </>}
  </Panel>
}
