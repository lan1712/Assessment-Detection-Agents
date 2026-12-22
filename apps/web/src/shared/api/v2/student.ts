import { invalid, isUuid, publishedResult } from './response.ts'
import { unpublishedStatuses } from './types.ts'
import type { Classroom, Delivery, Receipt, RunResult, StudentAssignment, StudentResult } from './types.ts'

export function studentResult(data: StudentResult): StudentResult {
  if (data?.status !== 'PUBLISHED')
    return unpublishedStatuses.includes(data?.status) ? { status: data.status } : invalid()
  return publishedResult(data)
}

export function runResult(data: RunResult): RunResult {
  if (data?.status === 'FAILED' || data?.status === 'PROCESSING') return { status: data.status }
  if (data?.status !== 'DONE') return invalid()
  const { passed, total, output } = data
  if (typeof output === 'string' && passed === undefined && total === undefined) return { status: 'DONE', output }
  if (output !== undefined || passed === undefined || total === undefined || !Number.isInteger(passed) ||
      !Number.isInteger(total) || passed < 0 || passed > total) return invalid()
  return { status: 'DONE', passed, total }
}

export function studentAssignment(data: StudentAssignment): StudentAssignment {
  if (typeof data?.title !== 'string' || typeof data.statement !== 'string' ||
      !['HTML', 'TEXT'].includes(data.format) || !Array.isArray(data.languages) || !data.languages.length ||
      !Array.isArray(data.public_tests)) return invalid()
  return {
    title: data.title, statement: data.statement, format: data.format,
    languages: data.languages.map(item => {
      if (!['cpp', 'python'].includes(item?.language) || typeof item.template !== 'string' ||
          !Array.isArray(item.editable_lines)) return invalid()
      return { language: item.language, template: item.template, editable_lines: item.editable_lines.map(line => {
        if (!Number.isInteger(line?.from_line) || !Number.isInteger(line.to_line) ||
            line.from_line < 1 || line.to_line < line.from_line) return invalid()
        return { from_line: line.from_line, to_line: line.to_line }
      }) }
    }),
    public_tests: data.public_tests.flatMap(item => {
      if (!item || typeof item !== 'object') return invalid()
      if ('visibility' in item && item.visibility !== 'PUBLIC') return []
      if (typeof item.input !== 'string' || typeof item.expected_output !== 'string') return invalid()
      return [{ input: item.input, expected_output: item.expected_output }]
    }),
  }
}

export function joinedClass(data: Classroom): Classroom {
  if (!isUuid(data?.id) || typeof data.name !== 'string') return invalid()
  return { id: data.id, name: data.name }
}

export function studentDeliveries(data: Delivery[]): Delivery[] {
  if (!Array.isArray(data)) return invalid()
  return data.map(row => {
    if (!isUuid(row?.id) || !isUuid(row.class_id) || !isUuid(row.revision_id) ||
        !Number.isInteger(row.revision) || !['SCHEDULED', 'OPEN', 'CLOSED', 'GRADING', 'COMPLETED'].includes(row.status) ||
        !['AUTO', 'MANUAL'].includes(row.mode) || typeof row.opens_at !== 'string' ||
        typeof row.deadline_at !== 'string') return invalid()
    const { id, class_id, revision_id, revision, status, mode, opens_at, deadline_at } = row
    return { id, class_id, revision_id, revision, status, mode, opens_at, deadline_at }
  })
}

export function receipt(data: Receipt): Receipt {
  if (!isUuid(data?.submission_id) || typeof data.accepted_at !== 'string' ||
      !['cpp', 'python'].includes(data.language)) return invalid()
  const { submission_id, accepted_at, language } = data
  return { submission_id, accepted_at, language }
}
