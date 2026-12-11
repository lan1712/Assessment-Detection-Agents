import { Link } from 'react-router'
import { lecturerAssignments } from '../../../mocks/fixtures/assignments.ts'
import type { LecturerAssignment } from '../lecturer.types.ts'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { MetricCard } from '../../../shared/components/MetricCard.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { assignmentTone } from '../lecturerPresentation.ts'

export function LecturerDashboardPage() {
  const columns: DataColumn<LecturerAssignment>[] = [
    { key: 'assignment', label: 'Assignment', render: (item) => <><strong>{item.title}</strong><span className="table-subtext">{item.language}</span></> },
    { key: 'due', label: 'Due date', render: (item) => item.dueLabel },
    { key: 'submissions', label: 'Submissions', render: (item) => item.submissions },
    { key: 'status', label: 'Status', render: (item) => <StatusBadge tone={assignmentTone(item.status)}>{item.status}</StatusBadge> },
    { key: 'action', label: '', className: 'table-action', render: () => <Link className="text-link" to="/lecturer/gradebook">Manage <span aria-hidden="true">→</span></Link> },
  ]
  return <><PageHeader eyebrow="Lecturer workspace" title="Your workspace" description="Manage assignments and review assessment progress." action={<Link className="button button-primary" to="/lecturer/assignments/new">Create assignment <span aria-hidden="true">+</span></Link>} /><div className="metric-grid metric-grid-four"><MetricCard label="Assignments" value={lecturerAssignments.length} detail="Across your workspace" /><MetricCard label="Submissions" value={63} detail="Synthetic demo total" /><MetricCard label="Pending review" value={1} detail="Needs lecturer review" tone="warning" /><MetricCard label="Published" value={2} detail="Results released" tone="accent" /></div><Panel title="My assignments" description="Synthetic demo rows · lecturer preview." action={<Link className="text-link" to="/lecturer/gradebook">Open gradebook →</Link>}><DataTable columns={columns} getRowKey={(item) => item.id} rows={lecturerAssignments} /></Panel></>
}
