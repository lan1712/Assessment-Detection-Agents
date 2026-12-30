import { deviceZone, parseScheduleTime } from '../../../../shared/timeZone.ts'
import type { CreateRevision, Format, Language, ManualCase, TestDraft } from '../../../../shared/api/v2/types.ts'
import { statementText } from '../../../../shared/components/problem-editor/statement.ts'
import { rubricError, type RubricRow } from '../../../../mocks/authoring.ts'
import { formatRanges, parseRanges } from '../../../../mocks/editorModel.ts'
import { maximumStatement, statement as sumStatement } from '../../../../../../../contracts/staging-samples.mjs'

import { compatibleSamples } from '../../../student/submissions/solution.ts'

export type Starter = { language: Language; template: string; ranges: string }
export class InputError extends Error {}

// Mirrors the staging Worker's separate test-drafts and delivery checks.
export function problemSupport(statement: string) {
  const text = statement.trim()
  if (text === sumStatement || text === 'Add two numbers.') return 'delivery'
  return text === maximumStatement ? 'tests' : 'draft'
}

export function sourceLabel(test: TestDraft, translate: (text: string) => string = text => text) {
  const sources = { GEMINI: 'Gemini', MOCK: 'Mock', MANUAL: 'Manual' }
  const status = translate(test.verified ? 'Verified' : 'Unverified')
  return test.origin ? translate(sources[test.origin]) + ' \u00b7 ' + status : status
}

export function canEditTest(test: TestDraft, approved: boolean) {
  return !approved && test.origin === 'GEMINI' && test.version !== undefined && test.version > 0
}

// The v2 Worker counts UTF-16 code units, including surrounding whitespace.
export const testFieldLimit = { manual: 4096, gemini: 2048 } as const

export function testFieldError(value: string, limit: number) {
  if (value.includes('\0')) return 'Remove the NUL character.'
  if (value.length > limit) return 'Character limit exceeded.'
  if (!value.trim()) return 'A value is required.'
  return ''
}

export function validTestCase(draft: ManualCase, limit: number) {
  return !testFieldError(draft.input, limit) && !testFieldError(draft.expected_output, limit)
}

export function testActions(saved: TestDraft, draft: ManualCase) {
  const changed = saved.input !== draft.input || saved.expected_output !== draft.expected_output ||
    saved.visibility !== draft.visibility
  const valid = validTestCase(draft, testFieldLimit.gemini)
  return { save: valid && changed, verify: valid && !changed && !saved.verified }
}

export function selectableTest(test: TestDraft) {
  return test.verified && validTestCase(test, test.origin === 'GEMINI' ? testFieldLimit.gemini : testFieldLimit.manual)
}

// Approval only accepts IDs. Detect changes since the lecturer last reviewed these rows.
export function unchangedSelection(selected: TestDraft[], current: TestDraft[]) {
  return selected.every(before => {
    const after = current.find(test => test.id === before.id)
    return after && selectableTest(after) && after.version === before.version && after.origin === before.origin &&
      after.input === before.input && after.expected_output === before.expected_output && after.visibility === before.visibility
  })
}

export function reviewHint(tests: TestDraft[], ids: string[], verificationAvailable = false) {
  if (canReview('DONE', tests, ids)) return 'Ready for review.'
  if (ids.some(id => !tests.some(test => test.id === id && selectableTest(test))))
    return 'Refresh tests and select the current cases.'
  if (!tests.length) return 'Enter a public test or choose Generate Mock tests.'
  if (verificationAvailable && !tests.some(t => selectableTest(t) && t.visibility === 'PUBLIC') &&
      tests.some(t => canEditTest(t, false)))
    return 'Check the answer and verify at least one test marked Visible.'
  if (tests.length >= 10 && !tests.some(test => test.verified && test.visibility === 'PUBLIC'))
    return 'Delete a draft test to make room for a verified public test.'
  if (!tests.some(test => test.verified && test.visibility === 'PUBLIC'))
    return 'A verified public test is missing. Add a public test manually or generate Mock tests.'
  return 'Select at least one verified public test to continue.'
}

export function draftDetails(title: string, statement: string, configs: Starter[], format: Format = 'TEXT') {
  if (statement.length > 20000) throw new InputError('Shorten the problem statement to 20,000 characters or fewer.')
  const content = format === 'HTML' ? statementText(statement) : statement
  if (!title.trim() || !content.replace(/[\u200B-\u200D\uFEFF]/g, '').trim()) throw new InputError('Enter a title and problem statement.')
  if (!configs.length) throw new InputError('Choose at least one language.')
  const languages = configs.map(({ language, template, ranges }) => {
    if (template.length > 20000) throw new InputError(language + ": template exceeds 20,000 characters.")
    try { return { language, template, editable_lines: parseRanges(template, ranges) } }
    catch (cause) { throw new InputError(language + ': ' + (cause as Error).message) }
  })
  if (format === 'TEXT' && problemSupport(statement) === 'delivery') {
    for (const config of languages) {
      if (!compatibleSamples(config).length)
        throw new InputError(config.language + ': no supported sum sample fits this starter. Use an empty starter or match the lines of a supported sample.')
    }
  }
  return { title: title.trim(), statement: statement.trim(), format, languages }
}

export function draftBody(title: string, statement: string, configs: Starter[], rows: RubricRow[], format: Format = 'TEXT'): CreateRevision {
  const details = draftDetails(title, statement, configs, format)
  if (rows.length > 12 || rows.some(row => row.key.trim().length > 60 || row.description.trim().length > 500))
    throw new InputError('Use up to 12 criteria, with keys up to 60 characters and descriptions up to 500.')
  const issue = rubricError(rows)
  if (issue) throw new InputError(issue)
  return { ...details,
    rubric: rows.map(r => ({ key: r.key.trim(), description: r.description.trim(), max_score: Number(r.points) })) }
}

export function canReview(state: string | undefined, tests: TestDraft[], ids: string[]) {
  if (state !== 'DONE') return false
  try { approvalIds(tests, ids); return true }
  catch { return false }
}

export function approvalIds(tests: TestDraft[], ids: string[]) {
  const selected = tests.filter(t => ids.includes(t.id))
  if (ids.length > 10 || selected.length !== ids.length || selected.some(t => !selectableTest(t)) ||
    !selected.some(t => t.visibility === 'PUBLIC'))
    throw new InputError('Select 1–10 verified tests including a public test.')
  return selected.map(t => t.id)
}

export function schedule(start: string, end: string, now = Date.now(), zone = deviceZone()) {
  const opens = parseScheduleTime(start, zone), due = parseScheduleTime(end, zone)
  if (!Number.isFinite(opens) || !Number.isFinite(due)) throw new InputError('Choose valid, unambiguous times in this time zone.')
  if (!(due > opens && due > now)) throw new InputError('The deadline must be in the future and after opening.')
  return { opens_at: new Date(opens).toISOString(), deadline_at: new Date(due).toISOString() }
}

export type SelectionLines = [number, number]

// Dragging to column one stops just before that line.
export function selectedLines(first: number, last: number, column: number): SelectionLines {
  return [first, column === 1 && last > first ? last - 1 : last]
}

export function markLines(template: string, ranges: string, [first, last]: SelectionLines, editable: boolean) {
  const count = template.split('\n').length
  if (!template || first < 1 || last > count || first > last) throw new InputError('Select valid template lines.')
  const allowed = new Uint8Array(count + 1)
  if (ranges.trim()) {
    for (const range of parseRanges(template, ranges)) allowed.fill(1, range.from_line, range.to_line + 1)
  }
  allowed.fill(editable ? 1 : 0, first, last + 1)
  const result = []
  for (let i = 1; i <= count; i++) {
    if (!allowed[i]) continue
    const start = i
    while (allowed[i + 1]) i++
    result.push({ from_line: start, to_line: i })
  }
  return formatRanges(result)
}
