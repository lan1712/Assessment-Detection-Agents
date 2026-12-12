import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { studentAssignments } from '../../../mocks/fixtures/assignments.ts'
import type { StudentAssignment } from './assignment.types.ts'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { MetricCard } from '../../../shared/components/MetricCard.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { assignmentTone } from './assignmentPresentation.ts'

export function AssignmentListPage() {
  const [search, setSearch] = useState('')
  const rows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return query ? studentAssignments.filter((item) => `${item.title} ${item.course} ${item.language}`.toLowerCase().includes(query)) : studentAssignments
  }, [search])
  const columns: DataColumn<StudentAssignment>[] = [
    { key: 'assignment', label: 'Assignment', render: (item) => <><strong>{item.title}</strong><span className="table-subtext">{item.course}</span></> },
    { key: 'language', label: 'Language', render: (item) => <span className="language-tag">{item.language}</span> },
    { key: 'due', label: 'Due date', render: (item) => item.dueLabel },
    { key: 'status', label: 'Status', render: (item) => <StatusBadge tone={assignmentTone(item.status)}>{item.status}</StatusBadge> },
    { key: 'action', label: '', className: 'table-action', render: (item) => <Link className="text-link" to={`/student/assignments/${item.id}`}>View <span aria-hidden="true">→</span></Link> },
  ]

  return <>
    <PageHeader eyebrow="Student workspace" title="My assignments" description="Keep track of your programming work and submission status." action={<Link className="button button-primary" to="/student/join">Join assignment <span aria-hidden="true">+</span></Link>} />
    <div className="metric-grid metric-grid-three"><MetricCard label="Assignments" value={studentAssignments.length} detail="In your workspace" /><MetricCard label="In progress" value={studentAssignments.filter((item) => item.status === 'In progress').length} detail="Continue when ready" tone="accent" /><MetricCard label="Submitted" value={studentAssignments.filter((item) => item.status === 'Submitted').length} detail="Status only" /></div>
    <Panel title="Assignment list" description="Synthetic demo rows · Student view has no scores." className="assignment-panel"><div className="table-toolbar"><label className="search-field"><span aria-hidden="true">⌕</span><span className="sr-only">Search assignments</span><input onChange={(event) => setSearch(event.target.value)} placeholder="Search assignments" value={search} /></label><span className="table-count">{rows.length} shown</span></div><DataTable columns={columns} emptyMessage={search ? 'Try another title, course, or language.' : 'New assignments will appear here.'} emptyTitle={search ? 'No matching assignments' : 'No assignments yet'} getRowKey={(item) => item.id} rows={rows} /></Panel>
  </>
}
