import type { StudentAssignmentSummary } from './assignments/assignment.types.ts'
import type { StudentResultRow } from './results/studentResultsPresentation.ts'

export const resultFilters = ['All', 'Not submitted', 'Processing', 'Pending review', 'Published', 'Processing issue', 'Unavailable'] as const

export function resultGroup(row: StudentResultRow) {
  if (row.submissionError) return 'Unavailable'
  if (!row.submission) return 'Not submitted'
  switch (row.submission.processing_status) {
    case 'PUBLISHED': return 'Published'
    case 'PROCESSING_ERROR': return 'Processing issue'
    case 'PENDING_REVIEW': return 'Pending review'
    default: return 'Processing'
  }
}

export function canSubmit(item: StudentAssignmentSummary, now: number) {
  return item.status === 'OPEN' && (item.deadline_at === null || Date.parse(item.deadline_at) > now)
}

export function actionFor(row: StudentResultRow, now: number) {
  switch (resultGroup(row)) {
    case 'Unavailable': return 'Retry'
    case 'Not submitted': return canSubmit(row.assignment, now) ? 'Submit' : 'View assignment'
    case 'Published': return 'View result'
    case 'Processing issue': return 'View status'
    default: return row.submission?.processing_status === 'ACCEPTED' ? 'View submission' : 'Track progress'
  }
}

export function overview(rows: StudentResultRow[], now: number) {
  const due = (row: StudentResultRow) => Date.parse(row.assignment.deadline_at ?? '') || Infinity
  const published = (row: StudentResultRow) => Date.parse(row.submission?.result?.published_at ?? '') || 0
  return {
    todo: rows.filter(row => actionFor(row, now) === 'Submit').sort((a, b) => due(a) - due(b)),
    processing: rows.filter(row => ['Processing', 'Pending review'].includes(resultGroup(row))),
    recent: rows.filter(row => resultGroup(row) === 'Published').sort((a, b) => published(b) - published(a)),
    unavailable: rows.filter(row => resultGroup(row) === 'Unavailable'),
    issues: rows.filter(row => resultGroup(row) === 'Processing issue'),
  }
}

export function remaining(deadline: string | null, now: number) {
  if (!deadline) return 'No deadline'
  const ms = Date.parse(deadline) - now
  if (!Number.isFinite(ms)) return 'Deadline unavailable'
  if (ms <= 0) return 'Deadline passed'
  if (ms < 3600000) return Math.ceil(ms / 60000) + ' min left'
  const hours = Math.floor(ms / 3600000)
  return hours < 24 ? hours + 'h left' : Math.floor(hours / 24) + 'd ' + hours % 24 + 'h left'
}
