import { sections } from '../../../mocks/editorModel.ts'
import type { Delivery, LanguageConfig } from '../../../shared/api/v2/types.ts'

const limit = 256 * 1024
export const extension = (config: LanguageConfig) => config.language === 'cpp' ? '.cpp' : '.py'

export function sourceEdits(config: LanguageConfig, source: string) {
  if (!source.trim() || source.includes('\0')) throw new Error('Enter non-empty source without null characters.')
  if (new TextEncoder().encode(source).length > limit) throw new Error('Source exceeds 256 KiB.')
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
