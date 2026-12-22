import type { CreateDelivery, Schedule, PublicTest } from '../shared/api/v2/types.ts'
import { parseClasses, type Room } from './classes.ts'
import type { Assignment } from './languages.ts'
import { readDemo, roomsKey, scheduleKey } from './sharedStore.ts'

export type Plan = Omit<CreateDelivery, 'student_codes'>
export type Scheduled = Plan & { id: string; revision: number }
export type Edit = Schedule & Pick<Scheduled, 'id' | 'revision'>
type Data = { rooms: Room[]; items: Assignment[]; rows: Scheduled[] }
type Context = Data & { owner: string }
export type StudentItem = Omit<Assignment, 'grading'> & { public_tests?: PublicTest[]; classId?: string; className?: string; deadline?: string; closed?: boolean }

function valid(plan: Plan) {
  return plan && typeof plan.class_id === 'string' && typeof plan.revision_id === 'string'
    && (plan.mode === 'AUTO' || plan.mode === 'MANUAL')
    && typeof plan.opens_at === 'string' && typeof plan.deadline_at === 'string'
    && Date.parse(plan.opens_at) < Date.parse(plan.deadline_at)
}

export function parseSchedule(raw: string | null): Scheduled[] {
  if (raw === null) return []
  const rows = JSON.parse(raw)
  if (!Array.isArray(rows) || !rows.every(row => valid(row) && typeof row.id === 'string'
      && Number.isSafeInteger(row.revision) && row.revision >= 0)) throw new Error('Invalid schedule.')
  return rows
}

export function readSchedule(items = readDemo().items): Data {
  return { items, rooms: parseClasses(localStorage.getItem(roomsKey)), rows: parseSchedule(localStorage.getItem(scheduleKey)) }
}

export function phase(plan: Plan, now: number) {
  if (now < Date.parse(plan.opens_at)) return 'Scheduled'
  return now < Date.parse(plan.deadline_at) ? 'Open' : 'Closed'
}

export function assign(data: Context, plans: Plan[], now: number) {
  const rows = [...data.rows]
  const errors: { id: string; message: string }[] = []
  for (const plan of plans) {
    const room = data.rooms.find(r => r.id === plan.class_id && r.owner === data.owner)
    const item = data.items.find(i => i.id === plan.revision_id && (!i.owner || i.owner === data.owner))
    let message = ''
    if (!room || !item) message = 'Class or assignment unavailable.'
    else if (!valid(plan) || Date.parse(plan.deadline_at) <= now) message = 'Set a future deadline after opening.'
    else if (rows.some(row => row.class_id === plan.class_id && row.revision_id === plan.revision_id))
      message = 'Already assigned. Edit the existing schedule instead.'
    if (message) errors.push({ id: plan.class_id, message })
    else rows.push({ ...plan, id: crypto.randomUUID(), revision: 1 })
  }
  return { rows, errors }
}

export function reschedule(data: Context, edit: Edit, now: number) {
  const row = data.rows.find(r => r.id === edit.id)
  if (!row || !data.rooms.some(r => r.id === row.class_id && r.owner === data.owner))
    throw new Error('Class unavailable.')
  if (row.revision !== edit.revision) throw new Error('Schedule changed. Cancel and reopen the editor.')
  if (phase(row, now) === 'Closed') throw new Error('Submissions have closed.')
  const next = { ...row, mode: edit.mode, deadline_at: edit.deadline_at, revision: row.revision + 1 }
  if (!valid(next) || Date.parse(next.deadline_at) <= now) throw new Error('Set a future deadline after opening.')
  return data.rows.map(r => r === row ? next : r)
}

export function studentItems(data: Data, student: string, now: number): StudentItem[] {
  return data.items.flatMap<StudentItem>(({ id, owner, title, statement, format, languages, classOnly, grading }) => {
    const public_tests = grading?.tests.filter(t => t.selected && t.verified && t.visibility === 'PUBLIC')
      .map(({ input, expected_output }) => ({ input, expected_output }))
    const item = { id, owner, title, statement, format, languages, classOnly, public_tests }
    const assigned = data.rows.filter(row => row.revision_id === item.id)
    if (!assigned.length) return item.classOnly ? [] : [item]
    return assigned.flatMap(row => {
      const room = data.rooms.find(r => r.id === row.class_id && r.members.includes(student))
      const state = phase(row, now)
      if (!room || (item.owner && room.owner !== item.owner) || state === 'Scheduled') return []
      return [{ ...item, id: row.id, classId: room.id, className: room.name, deadline: row.deadline_at, closed: state === 'Closed' }]
    })
  })
}

export function localDate(value: string | number) {
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export function utc(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : ''
}
