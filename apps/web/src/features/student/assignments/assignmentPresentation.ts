import type { StatusTone } from '../../../shared/components/StatusBadge.tsx'
import type { AssignmentStatus, StudentAssignment } from './assignment.types.ts'

export function assignmentTone(status: StudentAssignment['status'] | AssignmentStatus): StatusTone {
  if (status === 'Open' || status === 'OPEN') return 'positive'
  if (status === 'In progress' || status === 'GRADING') return 'pending'
  if (status === 'CLOSED') return 'danger'
  return 'neutral'
}
