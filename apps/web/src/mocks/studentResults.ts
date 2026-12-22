import { resultFor } from './publication.ts'
import type { Language, StudentResult } from '../shared/api/v2/types.ts'
import type { StatusTone } from '../shared/components/StatusBadge.tsx'
import type { StudentItem } from './deliveries.ts'
import type { Receipt } from './languages.ts'

export type ResultRow = {
  id: string; title: string; className?: string; deadline?: string; language: Language; result: StudentResult
}

export function ownResults(items: StudentItem[], receipts: Receipt[], username: string): ResultRow[] {
  const visible = new Map(items.map(item => [item.id, item]))
  const rooms = new Map<string, Set<string>>()
  for (const { className, classId } of items) {
    if (!className || !classId) continue
    const ids = rooms.get(className) ?? new Set<string>()
    ids.add(classId)
    rooms.set(className, ids)
  }
  return receipts.flatMap<ResultRow>(receipt => {
    const item = visible.get(receipt.assignmentId)
    if (!item || receipt.student !== username) return []
    const { id, title, classId, deadline } = item
    const className = item.className && classId && (rooms.get(item.className)?.size ?? 0) > 1
      ? item.className + ' · ' + classId.slice(-6) : item.className
    return [{ id, title, className, deadline, language: receipt.language, result: resultFor(receipt.assessment, deadline) }]
  }).reverse()
}

export const presentation = {
  SUBMITTED: ['Submitted', 'info', 'Your submission was received. Mock submissions are not graded automatically.'],
  PROCESSING: ['Processing', 'info', 'Your submission is being checked.'],
  WAITING_SIMILARITY: ['Waiting for checks', 'info', 'Checks must finish before grading can continue.'],
  GRADING: ['Grading', 'info', 'Your result is still being processed.'],
  WAITING_DEADLINE: ['Waiting for deadline', 'pending', 'Grading is complete. Your score can be published once the deadline passes.'],
  PENDING_REVIEW: ['Pending review', 'pending', 'Your lecturer needs to review this result before publication.'],
  HELD: ['On hold', 'neutral', 'Your lecturer has paused publication.'],
  MEET_LECTURER: ['Meet lecturer', 'pending', 'Contact your lecturer to arrange a meeting.'],
  FAILED: ['Processing failed', 'danger', 'Contact your lecturer for help. You do not need to resubmit.'],
  PUBLISHED: ['Published', 'positive', ''],
} satisfies Record<StudentResult['status'], [string, StatusTone, string]>

// Separate fixtures, never assigned to a user's receipt or written to browser storage.
export const examples: ResultRow[] = [
  { id: 'loops', title: 'Sum of a sequence', className: 'Programming fundamentals', language: 'cpp',
    result: { status: 'WAITING_DEADLINE' } },
  { id: 'search', title: 'Binary search', className: 'Algorithms', language: 'python',
    result: { status: 'PUBLISHED', final_score: 8.25, ai_feedback: 'Your search handles empty lists and missing values.',
      teacher_feedback: 'Explain why the search interval gets smaller at each step.' } },
  { id: 'sort', title: 'Merge sort', className: 'Algorithms', language: 'cpp', result: { status: 'PENDING_REVIEW' } },
  { id: 'tree', title: 'Tree traversal', className: 'Data structures', language: 'python', result: { status: 'HELD' } },
  { id: 'stack', title: 'Balanced brackets', className: 'Data structures', language: 'cpp', result: { status: 'MEET_LECTURER' } },
  { id: 'matrix', title: 'Matrix transpose', className: 'Programming fundamentals', language: 'python', result: { status: 'GRADING' } },
]
