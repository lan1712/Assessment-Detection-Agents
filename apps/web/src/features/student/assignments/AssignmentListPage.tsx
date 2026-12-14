import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../../auth/useAuth.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { MetricCard } from '../../../shared/components/MetricCard.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { listAssignments } from './assignment.api.ts'
import type { AssignmentStatus, StudentAssignmentSummary } from './assignment.types.ts'
import { assignmentTone } from './assignmentPresentation.ts'

function statusLabel(status: AssignmentStatus): string {
  switch (status) {
    case 'OPEN': return 'Open'
    case 'CLOSED': return 'Closed'
    case 'GRADING': return 'Grading'
    case 'COMPLETED': return 'Completed'
    case 'DRAFT': return 'Draft'
  }
}

function deadlineLabel(deadline: string | null): string {
  if (!deadline) return 'No deadline'
  const date = new Date(deadline)
  return Number.isNaN(date.getTime()) ? 'Unavailable' : date.toLocaleString()
}

export function AssignmentListPage() {
  const { mode, accessToken } = useAuth()
  const [assignments, setAssignments] = useState<StudentAssignmentSummary[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  async function loadAssignments(token: string) {
    setLoading(true)
    setError(null)
    try {
      const response = await listAssignments(token)
      setAssignments(response.assignments)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load assignments.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (mode === 'api' && accessToken) void loadAssignments(accessToken)
    else setLoading(false)
  }, [accessToken, mode])

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return query ? assignments.filter(item => `${item.title} ${item.language}`.toLowerCase().includes(query)) : assignments
  }, [assignments, search])

  const columns: DataColumn<StudentAssignmentSummary>[] = [
    { key: 'assignment', label: 'Assignment', render: item => <><strong>{item.title}</strong><span className="table-subtext">Joined assignment</span></> },
    { key: 'language', label: 'Language', render: item => <span className="language-tag">{item.language === 'cpp' ? 'C++' : 'Python'}</span> },
    { key: 'due', label: 'Due date', render: item => deadlineLabel(item.deadline_at) },
    { key: 'status', label: 'Status', render: item => <StatusBadge tone={assignmentTone(item.status)}>{statusLabel(item.status)}</StatusBadge> },
    { key: 'action', label: '', className: 'table-action', render: item => <Link className="text-link" to={`/student/assignments/${item.id}`}>View <span aria-hidden="true">→</span></Link> },
  ]

  if (mode !== 'api' || !accessToken) {
    return <>
      <PageHeader eyebrow="Student workspace" title="My assignments" description="Assignments joined with your Student account." />
      <FeedbackState kind="error" title="Backend sign-in required" message="Sign in with a Student account using the backend API. This page does not show mock assignments." />
    </>
  }

  if (loading) return <><PageHeader eyebrow="Student workspace" title="My assignments" /><FeedbackState kind="loading" title="Loading assignments" message="Fetching your assignments from the backend." /></>
  if (error) return <><PageHeader eyebrow="Student workspace" title="My assignments" /><FeedbackState kind="error" title="Assignments could not be loaded" message={error} action={{ label: 'Try again', onClick: () => void loadAssignments(accessToken) }} /></>

  const openCount = assignments.filter(item => item.status === 'OPEN').length
  const completedCount = assignments.filter(item => item.status === 'COMPLETED').length

  return <>
    <PageHeader eyebrow="Student workspace" title="My assignments" description="Assignments joined to your Student account." action={<Link className="button button-primary" to="/student/join">Join assignment <span aria-hidden="true">+</span></Link>} />
    <div className="metric-grid metric-grid-three">
      <MetricCard label="Assignments" value={assignments.length} detail="In your workspace" />
      <MetricCard label="Open" value={openCount} detail="Available to work on" tone="accent" />
      <MetricCard label="Completed" value={completedCount} detail="Finished assessments" />
    </div>
    <Panel title="Assignment list" description="Assignments are loaded from the backend. Scores are not shown here." className="assignment-panel">
      <div className="table-toolbar"><label className="search-field"><span aria-hidden="true">⌕</span><span className="sr-only">Search assignments</span><input onChange={event => setSearch(event.target.value)} placeholder="Search assignments" value={search} /></label><span className="table-count">{rows.length} shown</span></div>
      <DataTable columns={columns} emptyMessage={search ? 'Try another title or language.' : 'Join an assignment with the code from your lecturer.'} emptyTitle={search ? 'No matching assignments' : 'No assignments yet'} getRowKey={item => item.id} rows={rows} />
    </Panel>
  </>
}
