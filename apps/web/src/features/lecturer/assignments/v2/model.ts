import type { CreateRevision, Language, TestDraft } from '../../../../shared/api/v2/types.ts'
import { rubricError, type RubricRow } from '../../../../mocks/authoring.ts'
import { parseRanges } from '../../../../mocks/editorModel.ts'

export type Starter = { language: Language; template: string; ranges: string }
export class InputError extends Error {}

export function draftBody(title: string, statement: string, configs: Starter[], rows: RubricRow[]): CreateRevision {
  if (!title.trim() || !statement.trim()) throw new InputError('Enter a title and problem statement.')
  if (!configs.length) throw new InputError('Choose at least one language.')
  if (rows.length > 12 || rows.some(row => row.key.trim().length > 60 || row.description.trim().length > 500))
    throw new InputError('Use up to 12 criteria, with keys up to 60 characters and descriptions up to 500.')
  const issue = rubricError(rows)
  if (issue) throw new InputError(issue)
  const languages = configs.map(({ language, template, ranges }) => {
    try { return { language, template, editable_lines: parseRanges(template, ranges) } }
    catch (cause) { throw new InputError(language + ': ' + (cause as Error).message) }
  })
  return { title: title.trim(), statement: statement.trim(), format: 'TEXT', languages,
    rubric: rows.map(r => ({ key: r.key.trim(), description: r.description.trim(), max_score: Number(r.points) })) }
}

export function approvalIds(tests: TestDraft[], ids: string[]) {
  const selected = tests.filter(t => ids.includes(t.id))
  if (ids.length > 10 || selected.length !== ids.length || selected.some(t => !t.verified) ||
    !selected.some(t => t.visibility === 'PUBLIC'))
    throw new InputError('Select 1–10 verified tests including a public test.')
  return selected.map(t => t.id)
}

export function schedule(start: string, end: string, now = Date.now()) {
  const opens = Date.parse(start), due = Date.parse(end)
  if (!(due > opens && due > now)) throw new InputError('The deadline must be in the future and after opening.')
  return { opens_at: new Date(opens).toISOString(), deadline_at: new Date(due).toISOString() }
}
