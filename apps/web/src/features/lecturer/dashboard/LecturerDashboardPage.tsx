import { formatDateTime } from '../../../shared/display.ts'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../../auth/useAuth.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { MetricCard } from '../../../shared/components/MetricCard.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { listAllAssignments } from '../assignments/assignment.api.ts'
import type { AssignmentStatus, AssignmentSummary } from '../assignments/assignment.types.ts'
import { assignmentTone } from '../lecturerPresentation.ts'
import { ReviewOverview } from './ReviewOverview.tsx'

function statusLabel(status: AssignmentStatus): string {
  switch (status) {
    case 'DRAFT': return 'Draft'
    case 'OPEN': return 'Open'
    case 'CLOSED': return 'Closed'
    case 'GRADING': return 'Grading'
    case 'COMPLETED': return 'Completed'
  }
}

function deadlineLabel(deadline: string | null): string {
  if (!deadline) return 'Not set'
  const date = new Date(deadline)
  return Number.isNaN(date.getTime()) ? 'Unavailable' : formatDateTime(date)
}

export function LecturerDashboardPage() {
  const { mode, accessToken } = useAuth()
  const [assignments, setAssignments] = useState<AssignmentSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [total, setTotal] = useState(0)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (mode !== 'api' || !accessToken) return
    const controller = new AbortController()
    const { signal } = controller
    setLoading(true)
    setError(null)
    void listAllAssignments(accessToken, signal).then(result => {
      if (signal.aborted) return
      setAssignments(result.assignments)
      setTotal(result.total)
    }).catch(cause => {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load assignments.')
    }).finally(() => {
      if (!signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [accessToken, mode, revision])

  const columns: DataColumn<AssignmentSummary>[] = [
    { key: 'assignment', label: 'Assignment', render: item => <><strong>{item.title}</strong><span className="table-subtext">{item.language === 'cpp' ? 'C++' : 'Python'}</span></> },
    { key: 'due', label: 'Due date', render: item => deadlineLabel(item.deadline_at) },
    { key: 'status', label: 'Status', render: item => <StatusBadge tone={assignmentTone(item.status)}>{statusLabel(item.status)}</StatusBadge> },
    { key: 'action', label: '', className: 'table-action', render: item => <Link className="text-link" to={`/lecturer/assignments/${item.id}`}>View</Link> },
  ]

  if (mode !== 'api' || !accessToken) {
    return <>
      <PageHeader eyebrow="Lecturer workspace" title="Your workspace" description="Manage assignments and review assessment progress." />
      <FeedbackState kind="error" title="Backend sign-in required" message="Sign in with a Lecturer account using the backend API. Overview does not show mock assignment totals." />
    </>
  }

  if (loading) return <><PageHeader eyebrow="Lecturer workspace" title="Your workspace" /><FeedbackState kind="loading" title="Loading assignments" message="Fetching assignments from the backend." /></>
  if (error) return <><PageHeader eyebrow="Lecturer workspace" title="Your workspace" /><FeedbackState kind="error" title="Overview could not be loaded" message={error} action={{ label: 'Try again', onClick: () => setRevision(n => n + 1) }} /></>

  const count = (status: AssignmentStatus) => assignments.filter(item => item.status === status).length
  return <>
    <PageHeader eyebrow="Lecturer workspace" title="Your workspace" description="Track upcoming deadlines and review student submissions." action={<div className="dashboard-actions"><Link className="button button-secondary" to="/lecturer/assignments">All assignments</Link><Link className="button button-primary" to="/lecturer/assignments/new">Create assignment <span aria-hidden="true">+</span></Link></div>} />
    <div className="metric-grid metric-grid-four">
      <MetricCard label="Assignments" value={total} detail="Across your workspace" />
      <MetricCard label="Draft" value={count('DRAFT')} detail="Saved, not yet open" tone="warning" />
      <MetricCard label="Open" value={count('OPEN')} detail="Reported as open" tone="accent" />
      <MetricCard label="Grading" value={count('GRADING')} detail="In assessment" />
    </div>
    <ReviewOverview assignments={assignments} token={accessToken} />
    <Panel title="My assignments" description="Assignment status and deadlines from the backend."
      action={<button type="button" className="text-link" onClick={() => setRevision(n => n + 1)}>Refresh workspace</button>}>
      <DataTable columns={columns} emptyMessage="Create an assignment to see it here." emptyTitle="No assignments yet" getRowKey={item => item.id} rows={assignments} />
    </Panel>
  </>
}
