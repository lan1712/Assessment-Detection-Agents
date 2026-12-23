import type { UserRole } from '../app/navigation.ts'
import type { Classroom } from '../shared/api/v2/types.ts'

export type Room = Classroom & { owner: string; members: string[]; code?: string }
export type Actor = { role: UserRole; username: string }
export type Action =
  | { type: 'create'; name: string }
  | { type: 'rename'; id: string; name: string }
  | { type: 'issue'; id: string }
  | { type: 'add'; id: string; codes: string }
  | { type: 'remove'; id: string; member: string }
  | { type: 'join'; code: string }

const identity = (value: string) => value.trim().toLowerCase()

export function parseClasses(raw: string | null): Room[] {
  if (raw === null) return []
  const rows: unknown = JSON.parse(raw)
  if (!Array.isArray(rows) || !rows.every(row =>
    typeof row?.id === 'string' && typeof row.name === 'string' && typeof row.owner === 'string' &&
    (row.code === undefined || typeof row.code === 'string') && Array.isArray(row.members) &&
    row.members.every((member: unknown) => typeof member === 'string'))) throw new Error('Invalid class data.')
  return rows
}

export function mine(rows: Room[], actor: Actor): Classroom[] {
  const user = identity(actor.username)
  return rows.filter(row => actor.role === 'lecturer' ? row.owner === user : row.members.includes(user))
    .map(({ id, name }) => ({ id, name }))
}

function className(value: string) {
  if (!value.trim()) throw new Error('Enter a class name.')
  return value.trim()
}

export function change(rows: Room[], actor: Actor, action: Action): Room[] {
  const user = identity(actor.username)
  if (action.type === 'join') {
    const code = action.code.trim().toUpperCase()
    const room = rows.find(row => row.code === code)
    if (actor.role !== 'student' || !code || !room) throw new Error('Invalid or expired class code.')
    if (room.members.includes(user)) throw new Error('You already belong to this class.')
    return rows.map(row => row === room ? { ...room, members: [...room.members, user] } : row)
  }
  if (actor.role !== 'lecturer') throw new Error('Only lecturers can manage classes.')
  if (action.type === 'create') return [
    { id: crypto.randomUUID(), owner: user, name: className(action.name), members: [] }, ...rows,
  ]
  const room = rows.find(row => row.id === action.id && row.owner === user)
  if (!room) throw new Error('Class unavailable.')
  const next = { ...room }
  switch (action.type) {
    case 'rename':
      next.name = className(action.name)
      break
    case 'issue':
      do { next.code = crypto.randomUUID().slice(0, 8).toUpperCase() }
      while (rows.some(row => row.code === next.code))
      break
    case 'add': {
      const codes = action.codes.split(/[,;\s]+/).filter(Boolean).map(identity)
      if (!codes.length) throw new Error('Enter student codes.')
      const members = new Set([...room.members, ...codes])
      if (members.size !== room.members.length + codes.length)
        throw new Error('Duplicate or existing student code. No students were added.')
      next.members = [...members]
      break
    }
    case 'remove':
      if (!room.members.includes(action.member)) throw new Error('Student not found.')
      next.members = room.members.filter(member => member !== action.member)
      delete next.code
      break
  }
  return rows.map(row => row === room ? next : row)
}
