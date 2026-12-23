import { ApiError } from '../../shared/api/errors.ts'

class InvalidClassInput extends Error {}

export function className(value: string) {
  const name = value.trim()
  if (!name || name.length > 160) throw new InvalidClassInput('Enter a class name of 1–160 characters.')
  return name
}

export function studentCodes(value: string) {
  const codes = [...new Set(value.split(/[\s,;]+/).filter(Boolean))]
  if (!codes.length || codes.length > 40 || codes.some(code => code.length > 40))
    throw new InvalidClassInput('Enter 1–40 student codes, up to 40 characters each.')
  return codes
}

export function classroomError(cause: unknown, kind: 'join' | 'read' | 'write') {
  if (cause instanceof InvalidClassInput) return cause.message
  if (cause instanceof ApiError) {
    if (cause.status === 403) return 'You do not have permission to perform this action.'
    if (cause.code === 'SESSION_RENEWED') return 'Session renewed. Please submit again.'
    if (cause.status === 429) return 'Too many requests. Please try again later.'
    if (kind === 'join' && [400, 404, 422].includes(cause.status))
      return 'This class code is invalid or expired. Ask your lecturer for a new code.'
    if (cause.status === 404) return 'Class not found. Refresh your classes.'
    if (cause.status === 422 || cause.status === 400)
      return 'Check the class name or registered student codes. For large lists, try smaller batches.'
  }
  return kind === 'read' ? 'Could not load the list. Please refresh.'
    : 'Could not confirm the change. Check the class before trying again.'
}
