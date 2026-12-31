import { invalid, isUuid } from './response.ts'
import { languages } from './types.ts'
import type * as V from './types.ts'

type Decoder<T> = (value: unknown) => T

// Only project declared fields, including on nested records.
function record<T extends object>(fields: { [K in keyof T]: Decoder<T[K]> }): Decoder<T> {
  return value => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
    const result = {} as T
    for (const key in fields) result[key] = fields[key]((value as Record<string, unknown>)[key])
    return result
  }
}

function list<T>(decode: Decoder<T>, min = 0, max = Infinity): Decoder<T[]> {
  return value => Array.isArray(value) && value.length >= min && value.length <= max
    ? value.map(decode) : invalid()
}

function choice<T extends string>(...values: T[]): Decoder<T> {
  return value => values.find(item => item === value) ?? invalid()
}

const uuid = (v: unknown) => isUuid(v) ? v : invalid()
const text = (v: unknown) => typeof v === 'string' ? v : invalid()
const required = (v: unknown) => text(v) || invalid()
const flag = (v: unknown) => typeof v === 'boolean' ? v : invalid()
const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : invalid()

export function timestamp(value: unknown): string {
  const date = text(value)
  // Date.parse alone accepts date-only strings and rolls Feb 30 into March.
  if (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(date) ||
      !Number.isFinite(Date.parse(date))) return invalid()
  const day = date.slice(0, 10)
  return new Date(day).toISOString().startsWith(day) ? date : invalid()
}

export const classroom = record<V.Classroom>({ id: uuid, name: required })
export const classes = list(classroom)
export const members = list(record<V.Member>({ student_id: uuid, student_code: text, display_name: text }))
export const membership = record({ affected: count })
export const joinCode = record({ join_code: required })

const identity = { assessment_id: uuid, revision_id: uuid }
export const revision = record<V.RevisionIdentity>(identity)
export const revisions = list(record<V.RevisionSummary>({ ...identity, title: text, version: count, approved: flag }))
const detail = record<V.RevisionDetail>({
  ...identity, title: required, version: count, approved: flag, statement: required, format: choice('TEXT', 'HTML'),
  languages: list(record<V.LanguageConfig>({
    language: choice(...languages), template: text, editable_lines: list(lineRange),
  }), 1, languages.length),
  rubric: list(record<V.Criterion>({
    key: required, description: required,
    max_score: v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 10 ? v : invalid(),
  }), 1),
})

export function revisionDetail(value: unknown, id: string) {
  const data = detail(value)
  if (data.revision_id !== id || new Set(data.languages.map(item => item.language)).size !== data.languages.length)
    return invalid()
  for (const item of data.languages) {
    const lines = item.template ? item.template.split(/\r\n?|\n/).length : 0
    let last = 0
    for (const range of item.editable_lines) {
      if (range.from_line <= last || range.to_line > lines) return invalid()
      last = range.to_line
    }
  }
  return data
}

export const task = record({ task_id: uuid })
export const manualTest = record({ id: uuid, verified: flag })
const testFields = record<V.TestDraft>({
  id: uuid, visibility: choice('PUBLIC', 'HIDDEN'), input: text, expected_output: text, verified: flag,
})
function testDraft(value: unknown): V.TestDraft {
  const test = testFields(value)
  const raw = value as Record<string, unknown>
  if (raw.origin !== undefined) test.origin = choice('MANUAL', 'MOCK', 'GEMINI')(raw.origin)
  if (raw.version !== undefined) test.version = count(raw.version) || invalid()
  if (raw.verified_by !== undefined) test.verified_by = raw.verified_by === null ? null : uuid(raw.verified_by)
  if (raw.verified_at !== undefined) test.verified_at = raw.verified_at === null ? null : timestamp(raw.verified_at)
  if (raw.verification_method !== undefined)
    test.verification_method = raw.verification_method === null ? null : choice('MANUAL', 'MOCK')(raw.verification_method)
  return test
}

export const tests = record<V.TestList>({
  state: choice('PROCESSING', 'DONE', 'FAILED'),
  tests: list(testDraft),
})

export function testWrite(value: unknown, id: string, version: number, verify: boolean): V.TestWriteResponse {
  const { test } = record({ test: testDraft })(value)
  if (test.id !== id || test.origin !== 'GEMINI' || !test.version || test.version <= version ||
      test.verified !== verify) return invalid()
  if (verify ? !test.verified_by || !test.verified_at || test.verification_method !== 'MANUAL'
    : test.verified_by || test.verified_at || test.verification_method) return invalid()
  return { test }
}
export const removal = record({ removed: flag })
export const approval = record({ revision_id: uuid })

export const delivery = record<V.Delivery>({
  id: uuid, class_id: uuid, revision_id: uuid, revision: count, mode: choice('AUTO', 'MANUAL'),
  status: choice('SCHEDULED', 'OPEN', 'CLOSED', 'GRADING', 'COMPLETED'), opens_at: timestamp, deadline_at: timestamp,
})
export const deliveries = list(delivery)

export function savedDelivery(value: unknown, target: V.CreateDelivery, schedule: V.Schedule) {
  const row = delivery(value)
  if (row.class_id !== target.class_id || row.revision_id !== target.revision_id ||
      row.mode !== schedule.mode || Date.parse(row.opens_at) !== Date.parse(target.opens_at) ||
      Date.parse(row.deadline_at) !== Date.parse(schedule.deadline_at)) return invalid()
  return row
}
export const run = record({ run_id: uuid })
export const receipt = record<V.Receipt>({ submission_id: uuid, accepted_at: timestamp, language: choice(...languages) })
export const preview = record<V.GradePreview>({
  delivery_id: uuid, class_name: required, title: required, revision: count, received: count, eligible: count, will_close: flag,
})
export const batch = record<V.Batch>({ delivery_id: uuid, batch_id: uuid, accepted_count: count, closed_at: timestamp })
export const progress = record<V.BatchProgress>({
  batch, status: choice('GRADING', 'BLOCKED', 'AWAITING_REVIEW', 'COMPLETED'), published: count, blocked: count,
})

const range = record<V.LineRange>({ from_line: count, to_line: count })
export function lineRange(value: unknown) {
  const lines = range(value)
  return lines.from_line >= 1 && lines.to_line >= lines.from_line ? lines : invalid()
}

const pairs = list(record<V.Pair>({
  left_id: uuid, right_id: uuid, left_lines: list(lineRange), right_lines: list(lineRange),
  percent: v => typeof v === 'number' && v >= 0 && v <= 100 ? v : invalid(),
}))

export function similarity(data: V.Similarity): V.Similarity {
  if (data?.availability === 'UNAVAILABLE') {
    if (!Array.isArray(data.pairs) || data.pairs.length) return invalid()
    return { availability: 'UNAVAILABLE', pairs: [], reason: choice('NO_PEER', 'PROVIDER_ERROR')(data.reason) }
  }
  if (!data || data.reason !== undefined) return invalid()
  return { availability: choice('AVAILABLE', 'PARTIAL', 'WAITING')(data.availability), pairs: pairs(data.pairs),
    ...(data.provider === 'GROUP11' ? { provider: data.provider } : {}) }
}

export const source = record<V.Source>({ language: choice(...languages), source_code: required })
export const viva = list(record<V.VivaQuestion>({
  question: required, expected_answer: required, evidence_lines: list(lineRange, 1),
}), 2, 3)
export const hold = record({ revision: count, held: flag })
