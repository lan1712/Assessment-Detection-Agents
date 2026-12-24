import type { BatchProgress, Delivery, GradebookRow, GradePreview } from '../../../shared/api/v2/types.ts'

export const statusLabel: Record<GradebookRow['status'], string> = {
  SUBMITTED: 'Submitted', PROCESSING: 'Processing', WAITING_SIMILARITY: 'Waiting for similarity',
  GRADING: 'Grading', WAITING_DEADLINE: 'Waiting for deadline', HELD: 'On hold',
  PENDING_REVIEW: 'Pending review', MEET_LECTURER: 'Viva required', FAILED: 'Failed', PUBLISHED: 'Published',
}

export function publicationLabel(row: GradebookRow) {
  if (row.status !== 'PUBLISHED') return
  switch (row.publication_method) {
    case 'AUTO': return 'Published automatically'
    case 'KEEP': return 'Kept by lecturer'
    case 'ADJUST': return 'Adjusted by lecturer'
  }
}

export function canEdit(row: Delivery, now = Date.now()) {
  return ['SCHEDULED', 'OPEN'].includes(row.status) && now < Date.parse(row.deadline_at)
}

export function canGrade(row: Delivery, count: number, now = Date.now()) {
  return ['OPEN', 'CLOSED'].includes(row.status) && now >= Date.parse(row.opens_at) && count > 0
}

export function confirmBody(row: Delivery, preview: GradePreview, count: number) {
  if (!canGrade(row, count) || row.id !== preview.delivery_id || row.revision !== preview.revision ||
      !preview.will_close || preview.received !== count || preview.received > preview.eligible)
    throw new Error('Preview no longer matches this delivery.')
  return { revision: preview.revision, confirm_close: true as const }
}

export function needsPoll(status: BatchProgress['status'], rows: GradebookRow[]) {
  return status === 'GRADING' && rows.some(r =>
    ['SUBMITTED', 'PROCESSING', 'WAITING_SIMILARITY', 'GRADING'].includes(r.status))
}

export function localDeadline(value: string) {
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19)
}
