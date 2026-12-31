import { invalid, publishedResult } from './response.ts'
import { lineRange } from './resources.ts'
import { unpublishedStatuses } from './types.ts'
import type { RunResult, StudentAssignment, StudentResult } from './types.ts'

export function studentResult(data: StudentResult): StudentResult {
  if (data?.status !== 'PUBLISHED')
    return unpublishedStatuses.includes(data?.status) ? { status: data.status } : invalid()
  return publishedResult(data)
}

export function runResult(data: RunResult): RunResult {
  if (data?.status === 'FAILED' && typeof data.error_code === 'string')
    return { status: 'FAILED', error_code: data.error_code }
  if (data?.status === 'FAILED' || data?.status === 'PROCESSING' || data?.status === 'QUEUED')
    return { status: data.status }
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
    ...(data.ide_queue === true && { ide_queue: true }),
    languages: data.languages.map(item => {
      if (!['cpp', 'python'].includes(item?.language) || typeof item.template !== 'string' ||
          !Array.isArray(item.editable_lines)) return invalid()
      return { language: item.language, template: item.template, editable_lines: item.editable_lines.map(lineRange) }
    }),
    public_tests: data.public_tests.flatMap(item => {
      if (!item || typeof item !== 'object') return invalid()
      if ('visibility' in item && item.visibility !== 'PUBLIC') return []
      if (typeof item.input !== 'string' || typeof item.expected_output !== 'string') return invalid()
      return [{ input: item.input, expected_output: item.expected_output }]
    }),
  }
}
