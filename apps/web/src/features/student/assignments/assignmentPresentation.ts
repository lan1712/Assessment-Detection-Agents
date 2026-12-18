import type { StatusTone } from '../../../shared/components/StatusBadge.tsx'
import type { AssignmentStatus, StudentAssignment, StudentAssignmentSummary } from './assignment.types.ts'

export function upcomingAssignments(rows: StudentAssignmentSummary[], now: number) {
  return rows.filter(row => row.status === 'OPEN' && row.deadline_at && Date.parse(row.deadline_at) > now)
    .sort((a, b) => Date.parse(a.deadline_at!) - Date.parse(b.deadline_at!))
}

export function assignmentTone(status: StudentAssignment['status'] | AssignmentStatus): StatusTone {
  if (status === 'Open' || status === 'OPEN') return 'positive'
  if (status === 'In progress' || status === 'GRADING') return 'pending'
  if (status === 'CLOSED') return 'danger'
  return 'neutral'
}
