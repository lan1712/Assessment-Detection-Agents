import type { StatusTone } from '../../../shared/components/StatusBadge.tsx'
import type { StudentAssignment } from './assignment.types.ts'

export function assignmentTone(status: StudentAssignment['status']): StatusTone {
  if (status === 'Open') return 'positive'
  if (status === 'In progress') return 'info'
  return 'neutral'
}
