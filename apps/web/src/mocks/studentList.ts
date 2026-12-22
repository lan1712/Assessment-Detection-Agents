import { normalize } from '../shared/normalize.ts'
import type { StudentItem } from './deliveries.ts'
import type { Receipt } from './languages.ts'

export const statuses = { todo: 'To submit', submitted: 'Submitted', missed: 'Missed' }
type Status = keyof typeof statuses
export type StudentRow = StudentItem & { status: Status }
type Group = { id: string; name: string; rows: StudentRow[]; submitted: number; total: number }
type Filters = { q?: string; room?: string; language?: string; status?: string }

export function studentList(items: StudentItem[], receipts: Receipt[], username: string, filters: Filters) {
  const received = new Set(receipts.filter(r => r.student === username).map(r => r.assignmentId))
  const query = normalize(filters.q ?? '')
  const groups = new Map<string, Group>()
  const counts = { todo: 0, submitted: 0, missed: 0 }
  let submitted = 0
  let visible = 0
  for (const item of items) {
    const id = item.classId ?? 'general'
    const group: Group = groups.get(id) ?? {
      id, name: item.className ?? 'General assignments', rows: [], submitted: 0, total: 0,
    }
    groups.set(id, group)
    group.total++
    const status: Status = received.has(item.id) ? 'submitted' : item.closed ? 'missed' : 'todo'
    if (status === 'submitted') { group.submitted++; submitted++ }
    if (filters.room && id !== filters.room) continue
    if (query && !normalize(item.title).includes(query) && !normalize(group.name).includes(query)) continue
    if (filters.language && !item.languages.some(l => l.language === filters.language)) continue
    counts[status]++
    if (filters.status && filters.status !== status) continue
    group.rows.push({ ...item, status })
    visible++
  }
  const rooms = [...groups.values()]
  const due = (row: StudentRow) => row.deadline ? Date.parse(row.deadline) : Infinity
  const rank = { todo: 0, missed: 1, submitted: 2 }
  for (const group of rooms) {
    group.rows.sort((a, b) => rank[a.status] - rank[b.status] || due(a) - due(b))
  }
  const matches = rooms.filter(g => g.rows.length)
  const next = (g: Group) => g.rows[0].status === 'todo' ? due(g.rows[0]) : Infinity
  matches.sort((a, b) => next(a) - next(b) || a.name.localeCompare(b.name))
  return { rooms, groups: matches, counts, submitted, visible, total: items.length }
}
