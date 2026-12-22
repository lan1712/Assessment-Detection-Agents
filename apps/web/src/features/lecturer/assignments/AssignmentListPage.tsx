import { formatDateTime } from '../../../shared/display.ts'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useAuth } from '../../auth/useAuth.ts'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { assignmentTone } from '../lecturerPresentation.ts'
import { findAssignments, pageOf, Pages, useListQuery } from '../../../shared/assignmentSearch.tsx'
import { listAllAssignments } from './assignment.api.ts'
import type { AssignmentStatus, AssignmentSummary } from './assignment.types.ts'

const pageSize = 20

function statusLabel(status: AssignmentStatus): string {
  return status.charAt(0) + status.slice(1).toLowerCase()
}

function deadlineLabel(value: string | null): string {
  if (!value) return 'Not set'
  const deadline = new Date(value)
  return Number.isNaN(deadline.getTime()) ? 'Unavailable' : formatDateTime(deadline)
}

export function AssignmentListPage() {
  const location = useLocation()
  const { mode, accessToken } = useAuth()
  const [assignments, setAssignments] = useState<AssignmentSummary[]>([])
  const { search, setSearch, status, setStatus, order, sort, requested, setPage } = useListQuery(['DRAFT', 'OPEN', 'CLOSED', 'GRADING', 'COMPLETED'])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [revision, retry] = useState(0)
  useEffect(() => {
    if (mode !== 'api' || !accessToken) return
    const controller = new AbortController()
    const { signal } = controller
    setLoading(true)
    setError(null)
    void listAllAssignments(accessToken, signal).then(items => {
      if (!signal.aborted) setAssignments(items.assignments)
    }).catch(cause => {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load assignments.')
    }).finally(() => { if (!signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [accessToken, mode, revision])
  const matches = findAssignments(assignments, search, order).filter(item => status === 'All' || item.status === status)
  const total = matches.length
  const { items: visibleAssignments, page, pages: totalPages } = pageOf(matches, requested, pageSize)

  const columns: DataColumn<AssignmentSummary>[] = [
    { key: 'assignment', label: 'Assignment', render: item => <><strong>{item.title}</strong><span className="table-subtext">{item.language === 'cpp' ? 'C++' : 'Python'}</span></> },
    { key: 'deadline', label: 'Deadline', render: item => deadlineLabel(item.deadline_at) },
    { key: 'status', label: 'Status', render: item => <StatusBadge tone={assignmentTone(item.status)}>{statusLabel(item.status)}</StatusBadge> },
    { key: 'action', label: '', className: 'table-action', render: item => <Link className="text-link" state={{ listSearch: location.search }} to={`/lecturer/assignments/${item.id}`}>View details</Link> },
  ]

  if (mode !== 'api' || !accessToken) return <><PageHeader eyebrow="Lecturer workspace" title="Assignments" /><FeedbackState kind="error" title="Backend sign-in required" message="Sign in with a Lecturer account using the backend API." /></>

  return <>
    <PageHeader eyebrow="Lecturer workspace" title="Assignments" description="Browse assignments owned by your Lecturer account." action={<Link className="button button-primary" to="/lecturer/assignments/new">Create assignment <span aria-hidden="true">+</span></Link>} />
    <Panel title="Your assignments" description={`${total} assignment${total === 1 ? '' : 's'} · Page ${page} of ${totalPages}`}>
      <div className="table-toolbar gradebook-filters">
        <label className="search-field"><span aria-hidden="true">⌕</span><span className="sr-only">Search assignment titles</span><input onChange={event => setSearch(event.target.value)} placeholder="Search assignments" value={search} /></label>
        <label className="assignment-status-filter"><span>Status</span><select onChange={event => setStatus(event.target.value)} value={status}><option value="All">All statuses</option><option value="DRAFT">Draft</option><option value="OPEN">Open</option><option value="CLOSED">Closed</option><option value="GRADING">Grading</option><option value="COMPLETED">Completed</option></select></label>
        {sort}
      </div>
      {loading ? <FeedbackState kind="loading" title="Loading assignments" message="Fetching assignments from the backend." />
        : error ? <FeedbackState kind="error" title="Assignments could not be loaded" message={error} action={{ label: 'Try again', onClick: () => retry(n => n + 1) }} />
          : <DataTable columns={columns} emptyTitle={assignments.length ? 'No matching assignments' : 'No assignments yet'} emptyMessage={assignments.length ? 'Change the search or status filter to see other assignments.' : 'Create an assignment to see it here.'} getRowKey={item => item.id} rows={visibleAssignments} />}
      {!loading && !error && <Pages page={page} pages={totalPages} setPage={setPage} />}
    </Panel>
  </>
}
