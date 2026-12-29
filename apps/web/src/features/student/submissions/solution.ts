import { samples } from '../../../../../../contracts/staging-samples.mjs'
import { clearIdeStorage, idePrefix } from '../../../shared/ideStorage.ts'
import { assemble, sections } from '../../../mocks/editorModel.ts'
import type { Delivery, LanguageConfig } from '../../../shared/api/v2/types.ts'

const limit = 256 * 1024
export const extension = (config: LanguageConfig) => config.language === 'cpp' ? '.cpp' : '.py'

export function sourceEdits(config: LanguageConfig, source: string) {
  if (!source.trim() || source.includes('\0')) throw new Error('Enter non-empty source without null characters.')
  if (new TextEncoder().encode(source).length > limit) throw new Error('Source exceeds 256 KiB.')
  return draftEdits(config, source)
}

export function compatibleSamples(config: LanguageConfig) {
  return samples[config.language].flatMap((source, index) => {
    try { return [{ index, edits: sourceEdits(config, source) }] }
    catch { return [] }
  })
}

// The editor can be empty while typing; Run and Submit still require sourceEdits.
export function draftEdits(config: LanguageConfig, source: string) {
  const text = source.replaceAll('\r\n', '\n')
  const edits: Record<number, string> = {}
  if (!config.template) {
    edits[0] = text
    return edits
  }
  const lines = text.split('\n')
  let offset = 0
  for (const [index, block] of sections(config).entries()) {
    const end = offset + block.text.split('\n').length
    const part = lines.slice(offset, end).join('\n')
    if (block.editable) edits[index] = part
    else if (part !== block.text) throw new Error('Keep locked lines in their original positions.')
    offset = end
  }
  if (offset !== lines.length) throw new Error('Keep the original number of template lines.')
  return edits
}

export async function readSolution(config: LanguageConfig, file: File) {
  if (!file.name.toLowerCase().endsWith(extension(config))) throw new Error('Choose a ' + extension(config) + ' file.')
  if (file.size > limit) throw new Error('Source exceeds 256 KiB.')
  let source: string
  try { source = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()) }
  catch { throw new Error('Could not read the file as UTF-8.') }
  return sourceEdits(config, source)
}

export function canSubmit(row: Delivery, now: number) {
  return row.status === 'OPEN' && Date.parse(row.opens_at) <= now && now < Date.parse(row.deadline_at)
}

export function percentage(passed: number, total: number) {
  return total ? Number((100 * passed / total).toFixed(2)) + '%' : 'No public tests available.'
}

export type EditsByLanguage = Record<string, Record<number, string>>

// A partially edited line can still contain instructor-provided code.
// For recovery without access, keep only new text, never the surrounding template.
function changedLine(before: string, after: string, starterWords: Set<string>) {
  if (!after || before.includes(after)) return ''
  if (before.trim() && after.includes(before)) after = after.replaceAll(before, '').trim()

  // Compare the surrounding tokens in order. An operator in a new expression
  // is still part of the draft even when the starter used it elsewhere.
  const tokens = /[\p{L}\p{N}_]+|\s+|./gu
  const starter = before.match(tokens) ?? []
  const line = after.match(tokens) ?? []
  let start = 0
  let end = line.length
  let last = starter.length
  while (start < end && line[start] === starter[start]) start++
  while (end > start && last > start && line[end - 1] === starter[last - 1]) { end--; last-- }
  const delta = line.slice(start, end)
  const own = delta.filter(token => !starterWords.has(token))
  return own.length === delta.length ? own.join('') : own.join('').trim()
}

// Editable blocks can include untouched lines alongside the student's edits.
export function draftForCopy(configs: LanguageConfig[], drafts: EditsByLanguage) {
  const result: EditsByLanguage = {}
  for (const config of configs) {
    const edits = drafts[config.language]
    if (!edits) continue
    const changed: Record<number, string> = {}
    const templateLines = new Set(config.template.split(/\r?\n/).map(line => line.trim()))
    const starterWords = new Set(config.template.match(/[\p{L}\p{N}_]+/gu))
    for (const [index, block] of sections(config).entries()) {
      const value = edits[index]
      if (!block.editable || !value || value === block.text) continue
      const starter = block.text.split('\n')
      // A paste can also move an entire starter line into a different block.
      const text = config.template ? value.split('\n')
        .map((line, i) => templateLines.has(line.trim()) ? '' : changedLine(starter[i] ?? '', line, starterWords))
        .filter(Boolean).join('\n') : value
      if (text.trim()) changed[index] = text
    }
    if (Object.keys(changed).length) result[config.language] = changed
  }
  return result
}

// An initial denial may happen before the server gives us a revision ID.
export function clearDeliveryDrafts(userId: string, id: string) {
  clearIdeStorage(idePrefix + JSON.stringify([userId, id]).slice(0, -1) + ',')
}

export function solutionDrafts(userId: string, row: Pick<Delivery, 'id' | 'revision_id'>) {
  const prefix = idePrefix + JSON.stringify([userId, row.id, row.revision_id]) + ':'
  const active = prefix + 'active'
  function restore(configs: LanguageConfig[]) {
    const edits: EditsByLanguage = {}
    let index = 0
    try {
      const selected = sessionStorage.getItem(active)
      for (const [i, config] of configs.entries()) {
        if (selected === config.language) index = i
        const source = sessionStorage.getItem(prefix + config.language)
        if (source === null || source.includes('\0') || new TextEncoder().encode(source).length > limit) continue
        try { edits[config.language] = draftEdits(config, source) }
        catch { /* Ignore a stale or tampered draft without losing other languages. */ }
      }
    } catch { /* Continue in memory when tab storage is blocked. */ }
    return { edits, index }
  }
  function select(language: string) {
    try { sessionStorage.setItem(active, language) } catch { /* Optional preference. */ }
  }
  function save(config: LanguageConfig, edits: Record<number, string>) {
    const key = prefix + config.language
    try {
      const blocks = sections(config)
      const source = assemble(blocks, edits)
      if (source === assemble(blocks, {})) sessionStorage.removeItem(key)
      else {
        if (source.includes('\0') || new TextEncoder().encode(source).length > limit) {
          sessionStorage.removeItem(key)
          return false
        }
        sessionStorage.setItem(key, source)
      }
      select(config.language)
      return true
    } catch {
      // Do not offer an older snapshot as the latest after a failed write.
      try { sessionStorage.removeItem(key) } catch { /* unavailable */ }
      return false
    }
  }
  return { restore, save, select, clear: () => clearIdeStorage(prefix) }
}
