import { normalize } from '../shared/normalize.ts'
import { validAuthoring, type Authoring } from './authoring.ts'

import { languages, type Language, type LanguageConfig, type Problem } from '../shared/api/v2/types.ts'
export { languages, type Language }
export const labels = { cpp: 'C++', python: 'Python' }
export const extensions = { cpp: '.cpp', python: '.py' }

export function optionsFor(selected: Language[], templates: Record<Language, string>, previous: LanguageConfig[] = []): LanguageConfig[] {
  if (!selected.length || new Set(selected).size !== selected.length ||
      selected.some(lang => !languages.includes(lang) || typeof templates[lang] !== 'string')) {
    throw new Error('Choose one or both languages.')
  }
  return selected.map(language => ({
    language, template: templates[language],
    editable_lines: previous.find(o => o.language === language)?.editable_lines ?? [],
  }))
}

// Mock identifiers are not API revision or delivery IDs.
export type Assignment = Problem & { id: string; owner: string; classOnly?: boolean; grading?: Authoring }

export function filterAssignments<T extends Assignment>(items: T[], query: string, filter: Language | 'all') {
  return items.filter(item => normalize(item.title).includes(normalize(query)) &&
    item.languages.some(o => filter === 'all' || o.language === filter))
}

type Upload = Pick<File, 'name' | 'size'>
export function checkFile(language: Language, file: Upload) {
  if (!file.name.endsWith(extensions[language])) return 'Choose a ' + extensions[language] + ' file.'
  if (!file.size || file.size > 256 * 1024) return 'Choose a non-empty file up to 256 KiB.'
  return ''
}

export type Receipt = { assignmentId: string; student: string; language: Language; filename: string; assessment?: import('./publication.ts').Assessment }
export function accept(item: Assignment, receipts: Receipt[], student: string, language: Language, file: Upload): Receipt {
  if (receipts.some(r => r.assignmentId === item.id && r.student === student)) throw new Error('Already submitted.')
  if (!item.languages.some(o => o.language === language)) throw new Error('Language not offered.')
  const error = checkFile(language, file)
  if (error) throw new Error(error)
  return { assignmentId: item.id, student, language, filename: file.name }
}

// Only drafts retain starter text for languages the lecturer temporarily disabled.
export type Draft = Assignment & { authoring?: Authoring; rangeInputs?: Record<Language, string>; templates?: Record<Language, string>; inactive?: LanguageConfig[] }

export function draftConfigs(draft?: Draft) {
  return [...(draft?.languages ?? []), ...(draft?.inactive ?? [])]
}

export type Demo = { items: Assignment[]; receipts: Receipt[]; drafts?: Draft[] }

export function parseDemo(raw: string): Demo {
  const data: Demo = JSON.parse(raw)
  // Migrate only the old tab shape. Never guess HTML for unmarked text.
  function invalid(a: Assignment) {
    if (!a || (a.classOnly !== undefined && typeof a.classOnly !== 'boolean') || ![a.id, a.owner, a.title, a.statement].every(v => typeof v === 'string')) return true
    if (a.grading !== undefined && !validAuthoring(a.grading, true)) return true
    if ('options' in a) {
      const oldFormat: unknown = a.format
      if (Object.hasOwn(a, 'languages') || !Array.isArray(a.options) ||
          (oldFormat !== undefined && oldFormat !== 'html' && oldFormat !== 'plain_text')) return true
      a.format = oldFormat === 'html' ? 'HTML' : 'TEXT'
      a.languages = a.options.map(o => ({ language: o?.language, template: o?.template_code, editable_lines: [] }))
      Reflect.deleteProperty(a, 'options')
    }
    if (a.format !== 'TEXT' && a.format !== 'HTML') return true
    if (!Array.isArray(a.languages) || !a.languages.length) return true
    return a.languages.some(o => !o || !languages.includes(o.language) || typeof o.template !== 'string'
      || !Array.isArray(o.editable_lines) || o.editable_lines.some(r => !r ||
        !Number.isSafeInteger(r.from_line) || !Number.isSafeInteger(r.to_line) ||
        r.from_line < 1 || r.to_line < r.from_line))
      || new Set(a.languages.map(o => o.language)).size !== a.languages.length
  }
  if (!Array.isArray(data.items) || data.items.some(invalid)
    || (data.drafts !== undefined && (!Array.isArray(data.drafts) || data.drafts.some(d =>
      invalid(d) || (d.authoring !== undefined && !validAuthoring(d.authoring))
      || (d.rangeInputs !== undefined && languages.some(lang => typeof d.rangeInputs?.[lang] !== 'string'))
      || (d.inactive !== undefined && (!Array.isArray(d.inactive) || invalid({ ...d, languages: draftConfigs(d) })))
      || (d.templates !== undefined && languages.some(lang => typeof d.templates?.[lang] !== 'string')))))
    || !Array.isArray(data.receipts) || data.receipts.some(r => !r || !languages.includes(r.language)
      || ![r.assignmentId, r.student, r.filename].every(v => typeof v === 'string'))) {
    throw new Error('Invalid mock workspace.')
  }
  return data
}
