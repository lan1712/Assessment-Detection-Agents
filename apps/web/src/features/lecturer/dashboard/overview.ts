import type { AssignmentSummary } from '../assignments/assignment.types.ts'
import type { GradebookRow } from '../lecturer.types.ts'
import { summarize } from '../assignments/assignmentProgress.ts'

export function upcoming(items: AssignmentSummary[], now: number) {
  return items.filter(item => item.status === 'OPEN' && Date.parse(item.deadline_at ?? '') > now)
    .sort((a, b) => Date.parse(a.deadline_at!) - Date.parse(b.deadline_at!))
    .slice(0, 3)
}

export function selectedAssignment(items: AssignmentSummary[], id: string | null) {
  if (id) return items.find(item => item.status !== 'DRAFT' && item.id === id)
  return items.find(item => item.status === 'GRADING')
    ?? items.find(item => item.status === 'OPEN')
    ?? items.find(item => item.status !== 'DRAFT')
}

export function reviewOverview(rows: GradebookRow[]) {
  const priority = (row: GradebookRow) => row.blocked ? 2 : row.risk === 'High' ? 0 : 1
  const actions = rows.filter(row => row.publication === 'Pending review' || (row.blocked && row.publication !== 'Published'))
    .sort((a, b) => priority(a) - priority(b))
  return { ...summarize(rows), high: rows.filter(row => row.risk === 'High').length, actions }
}
