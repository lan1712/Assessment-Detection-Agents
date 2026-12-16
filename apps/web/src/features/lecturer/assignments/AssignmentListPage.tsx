import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../../auth/useAuth.ts'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { assignmentTone } from '../lecturerPresentation.ts'
import { listAssignments } from './assignment.api.ts'
import type { AssignmentStatus, AssignmentSummary } from './assignment.types.ts'

const pageSize = 20

function statusLabel(status: AssignmentStatus): string {
  return status.charAt(0) + status.slice(1).toLowerCase()
}

function deadlineLabel(value: string | null): string {
  if (!value) return 'Not set'
  const deadline = new Date(value)
  return Number.isNaN(deadline.getTime()) ? 'Unavailable' : deadline.toLocaleString()
}

export function AssignmentListPage() {
  const { mode, accessToken } = useAuth()
  const [assignments, setAssignments] = useState<AssignmentSummary[]>([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ALL' | AssignmentStatus>('ALL')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadPage = useCallback(async (token: string, requestedPage: number) => {
    setLoading(true)
    setError(null)
    try {
      const result = await listAssignments(token, requestedPage, pageSize)
      setAssignments(result.assignments)
      setTotal(result.pagination.total)
      setTotalPages(Math.max(1, result.pagination.total_pages))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load assignments.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (mode === 'api' && accessToken) void loadPage(accessToken, page)
    else setLoading(false)
  }, [accessToken, loadPage, mode, page])

  const visibleAssignments = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return assignments.filter(assignment => (statusFilter === 'ALL' || assignment.status === statusFilter)
      && (!query || assignment.title.toLocaleLowerCase().includes(query)))
  }, [assignments, search, statusFilter])

  const columns: DataColumn<AssignmentSummary>[] = [
    { key: 'assignment', label: 'Assignment', render: item => <><strong>{item.title}</strong><span className="table-subtext">{item.language === 'cpp' ? 'C++' : 'Python'}</span></> },
    { key: 'deadline', label: 'Deadline', render: item => deadlineLabel(item.deadline_at) },
    { key: 'status', label: 'Status', render: item => <StatusBadge tone={assignmentTone(item.status)}>{statusLabel(item.status)}</StatusBadge> },
    { key: 'action', label: '', className: 'table-action', render: item => <Link className="text-link" to={`/lecturer/assignments/${item.id}`}>View details</Link> },
  ]

  if (mode !== 'api' || !accessToken) return <><PageHeader eyebrow="Lecturer workspace" title="Assignments" /><FeedbackState kind="error" title="Backend sign-in required" message="Sign in with a Lecturer account using the backend API." /></>

  return <>
    <PageHeader eyebrow="Lecturer workspace" title="Assignments" description="Browse assignments owned by your Lecturer account." action={<Link className="button button-primary" to="/lecturer/assignments/new">Create assignment <span aria-hidden="true">+</span></Link>} />
    <Panel title="Your assignments" description={`${total} assignment${total === 1 ? '' : 's'} · Page ${page} of ${totalPages}`}>
      <div className="table-toolbar assignment-list-toolbar">
        <label className="search-field"><span aria-hidden="true">⌕</span><span className="sr-only">Search assignment titles</span><input onChange={event => setSearch(event.target.value)} placeholder="Search this page" value={search} /></label>
        <label className="assignment-status-filter"><span>Status</span><select onChange={event => setStatusFilter(event.target.value as 'ALL' | AssignmentStatus)} value={statusFilter}><option value="ALL">All statuses</option><option value="DRAFT">Draft</option><option value="OPEN">Open</option><option value="CLOSED">Closed</option><option value="GRADING">Grading</option><option value="COMPLETED">Completed</option></select></label>
      </div>
      {loading ? <FeedbackState kind="loading" title="Loading assignments" message="Fetching this page from the backend." />
        : error ? <FeedbackState kind="error" title="Assignments could not be loaded" message={error} action={{ label: 'Try again', onClick: () => void loadPage(accessToken, page) }} />
          : <DataTable columns={columns} emptyTitle={assignments.length ? 'No matching assignments' : 'No assignments yet'} emptyMessage={assignments.length ? 'Change the search or status filter to see other assignments on this page.' : 'Create an assignment to see it here.'} getRowKey={item => item.id} rows={visibleAssignments} />}
      <div className="assignment-pagination"><span>Showing {assignments.length ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, total)} of {total}</span><div><button className="button button-secondary button-small" disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)} type="button">Previous</button><button className="button button-secondary button-small" disabled={loading || page >= totalPages} onClick={() => setPage(value => value + 1)} type="button">Next</button></div></div>
    </Panel>
  </>
}
