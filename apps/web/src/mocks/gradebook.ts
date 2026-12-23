import { resultFor, type Assessment } from './publication.ts'
import type { GradebookRow } from '../shared/api/v2/types.ts'
import { normalize } from '../shared/normalize.ts'
import type { readSchedule } from './deliveries.ts'
import type { Receipt } from './languages.ts'
import { presentation } from './studentResults.ts'

export const riskLabels = {
  low: 'Low', medium: 'Medium', high: 'High', unknown: 'Not assessed',
  NO_PEER: 'Không có bài cùng ngôn ngữ để so sánh', PROVIDER_ERROR: 'Lỗi dịch vụ so sánh',
}

export function reviewLabel(row: Grade) {
  const status = row.held ? 'HELD' : row.status
  return status === 'PENDING_REVIEW' ? 'Chờ giảng viên duyệt' : presentation[status][0]
}

export type Context = { delivery: string; assignment: string; title: string; room: string; className: string; deadline?: string }
export type Grade = Context & Omit<GradebookRow, 'submission_id' | 'student_id' | 'revision'> & { assessment?: Assessment }

export function lecturerRows(data: ReturnType<typeof readSchedule>, receipts: Receipt[], owner: string) {
  const rooms = new Map(data.rooms.filter(r => r.owner === owner).map(r => [r.id, r]))
  const assignments = new Map(data.items.filter(a => !a.owner || a.owner === owner).map(a => [a.id, a]))
  const deliveries = new Map<string, Context>()
  for (const item of assignments.values()) {
    if (item.owner && !item.classOnly) deliveries.set(item.id, {
      delivery: item.id, assignment: item.id, title: item.title, room: 'general', className: 'General',
    })
  }
  for (const plan of data.rows) {
    const room = rooms.get(plan.class_id)
    const item = assignments.get(plan.revision_id)
    if (room && item) deliveries.set(plan.id, {
      delivery: plan.id, assignment: item.id, title: item.title, room: room.id,
      className: room.name, deadline: plan.deadline_at,
    })
  }
  const rows = receipts.flatMap<Grade>(({ assignmentId, student, language, assessment }) => {
    const context = deliveries.get(assignmentId)
    if (!context || (context.room !== 'general' && !rooms.get(context.room)?.members.includes(student))) return []
    const result = resultFor(assessment, context.deadline)
    if (result.status === 'FAILED') return [{ ...context, student_code: student, language, held: false, status: 'FAILED' }]
    return [{ ...context, student_code: student, language, assessment, held: assessment?.held ?? false,
      status: result.status, proposed_score: assessment?.proposed, publication_method: assessment?.method,
      ...(assessment?.scenario === 'NO_PEER' ? { risk: null, reason: 'NO_PEER' as const } : { risk: assessment?.scenario }),
      ...(result.status === 'PUBLISHED' && { final_score: result.final_score }) }]
  })
  return { rows, contexts: [...deliveries.values()] }
}

export const queues = {
  all: 'All', manual: 'Manual review', waiting: 'Waiting for deadline', held: 'On hold',
  progress: 'In progress', published: 'Published', failed: 'Failed',
}
type Queue = keyof typeof queues

function queueOf(row: Grade): Exclude<Queue, 'all'> {
  if (row.held || row.status === 'HELD') return 'held'
  switch (row.status) {
    case 'PENDING_REVIEW': case 'MEET_LECTURER': return 'manual'
    case 'WAITING_DEADLINE': return 'waiting'
    case 'PUBLISHED': return 'published'
    case 'FAILED': return 'failed'
    default: return 'progress'
  }
}

export function filterGrades(rows: Grade[], params: URLSearchParams) {
  const q = normalize(params.get('q') ?? '')
  const queue = params.get('queue') ?? ''
  const active = Object.hasOwn(queues, queue) ? queue : 'all'
  const counts = { all: 0, manual: 0, waiting: 0, held: 0, progress: 0, published: 0, failed: 0 }
  const matches = (key: string, value?: string | null) => !params.get(key) || params.get(key) === value
  const visible = rows.filter(row => {
    if (!matches('room', row.room) || !matches('assignment', row.assignment) ||
        !matches('language', row.language) || !matches('risk', row.reason ?? row.risk ?? 'unknown') ||
        !normalize([row.student_code, row.title, row.className].join(' ')).includes(q)) return false
    const group = queueOf(row)
    counts.all++
    counts[group]++
    return active === 'all' || active === group
  })
  return { visible, counts, active }
}

const lab = { delivery: 'lab-a', assignment: 'search', title: 'Binary search', room: 'a', className: 'Algorithms A' }
const other = { ...lab, delivery: 'lab-b', room: 'b', className: 'Algorithms B' }
const trees = { ...other, delivery: 'trees-b', assignment: 'trees', title: 'Tree traversal' }

// Read-only examples are independent of browser receipts and the legacy review sandbox.
export const exampleGrades: Grade[] = [
  { ...lab, student_code: 'SV001', language: 'cpp', status: 'WAITING_DEADLINE', held: false, risk: 'low', proposed_score: 9 },
  { ...lab, student_code: 'SV002', language: 'python', status: 'PENDING_REVIEW', held: false, risk: 'medium', proposed_score: 7.5 },
  { ...lab, student_code: 'SV003', language: 'cpp', status: 'MEET_LECTURER', held: false, risk: 'high', proposed_score: 8 },
  { ...other, student_code: 'SV004', language: 'python', status: 'PENDING_REVIEW', held: false, risk: null, reason: 'NO_PEER', proposed_score: 6.75 },
  { ...other, student_code: 'SV005', language: 'cpp', status: 'PUBLISHED', held: false, risk: 'low', proposed_score: 8.25, final_score: 8.25, publication_method: 'AUTO' },
  { ...trees, student_code: 'SV006', language: 'python', status: 'HELD', held: true, risk: 'low', proposed_score: 7 },
  { ...trees, student_code: 'SV007', language: 'cpp', status: 'GRADING', held: false, risk: 'low' },
  { ...trees, student_code: 'SV008', language: 'cpp', status: 'FAILED', held: false, reason: 'PROVIDER_ERROR', risk: null },
]
