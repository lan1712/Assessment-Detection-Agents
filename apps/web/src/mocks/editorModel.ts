import type { Language, LanguageConfig, LineRange } from '../shared/api/v2/types.ts'

const lf = (text: string) => text.replace(/\r\n?/g, '\n')
export const formatRanges = (ranges: LineRange[]) => ranges.map(({ from_line, to_line }) =>
  from_line === to_line ? String(from_line) : from_line + '-' + to_line).join(', ')

export function parseRanges(template: string, value: string): LineRange[] {
  if (!template) return []
  const count = lf(template).split('\n').length
  const ranges = value.split(',').map(part => {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part.trim())
    if (!match) throw new Error('Choose editable lines, for example 2 or 2-4, 7.')
    const from_line = Number(match[1])
    const to_line = Number(match[2] ?? match[1])
    if (from_line < 1 || to_line < from_line || to_line > count)
      throw new Error('Use line numbers between 1 and ' + count + '.')
    return { from_line, to_line }
  }).sort((a, b) => a.from_line - b.from_line)
  const result: LineRange[] = []
  for (const range of ranges) {
    const previous = result.at(-1)
    if (previous && range.from_line <= previous.to_line) throw new Error('Editable ranges overlap.')
    if (previous && range.from_line === previous.to_line + 1) previous.to_line = range.to_line
    else result.push(range)
  }
  return result
}

export function configure(config: LanguageConfig, input: string, draft = false): LanguageConfig {
  try {
    const result = { ...config, editable_lines: parseRanges(config.template, input) }
    if (!draft && config.template.length > 256 * 1024 / 3) {
      // Each editable block can shrink to one empty line, but its separators remain.
      const minimum = sections(result).map(block => block.editable ? '' : block.text).join('\n')
      if (new TextEncoder().encode(minimum).length > 256 * 1024)
        throw new Error('Locked lines exceed 256 KiB. Shorten the starter or unlock more lines.')
    }
    return result
  }
  catch (error) {
    if (!draft) throw error
    return { ...config, editable_lines: [] }
  }
}

export type Block = { editable: boolean; text: string }
export function sections(config: LanguageConfig): Block[] {
  const { template, editable_lines } = config
  if (!template) return [{ editable: true, text: '' }]
  const lines = lf(template).split('\n')
  const blocks: Block[] = []
  let start = 0
  for (const range of parseRanges(template, formatRanges(editable_lines))) {
    const first = range.from_line - 1
    if (first > start) blocks.push({ editable: false, text: lines.slice(start, first).join('\n') })
    blocks.push({ editable: true, text: lines.slice(first, range.to_line).join('\n') })
    start = range.to_line
  }
  if (start < lines.length) blocks.push({ editable: false, text: lines.slice(start).join('\n') })
  return blocks
}

export function assemble(blocks: Block[], edits: Record<number, string>) {
  return blocks.map((b, index) => b.editable ? edits[index] ?? b.text : b.text).join('\n')
}

// Match whole lines in order. Editable regions may grow, but must retain at least one line.
function preservesLocked(blocks: Block[], text: string) {
  const padded = '\n' + text + '\n'
  let cursor = 0
  for (const [index, block] of blocks.entries()) {
    if (block.editable) {
      cursor = padded.indexOf('\n', cursor + 1)
      if (cursor < 0) return false
      continue
    }
    const fixed = '\n' + block.text + '\n'
    if (index === blocks.length - 1) return padded.length - fixed.length >= cursor && padded.endsWith(fixed)
    const start = padded.indexOf(fixed, cursor)
    if (start < 0 || (index === 0 && start !== 0)) return false
    cursor = start + fixed.length - 1
  }
  return true
}

export function sourceError(config: LanguageConfig, source: string): string {
  if (!source.trim()) return 'Enter a solution before submitting.'
  if (new TextEncoder().encode(source).length > 256 * 1024) return 'Source must not exceed 256 KiB.'
  if (!config.template) return ''
  let blocks: Block[]
  try { blocks = sections(config) }
  catch { return 'No valid editable lines. Ask your lecturer to check the template.' }
  const text = lf(source)
  const alternate = text.endsWith('\n') ? text.slice(0, -1) : text + '\n'
  return preservesLocked(blocks, text) ||
    (lf(config.template).endsWith('\n') !== text.endsWith('\n') && preservesLocked(blocks, alternate))
    ? '' : 'Keep all locked lines unchanged and in order. Check the starter code.'
}

const keywords = {
  cpp: new Set('int void auto return if else for while do switch case break continue bool true false double float long short unsigned signed char string const using namespace std class public private struct static template typename include vector cin cout nullptr new delete try catch'.split(' ')),
  python: new Set('def return if elif else for in is while break continue class import from as and or not True False None pass lambda try except finally raise with yield async await print input range len int str float list dict set'.split(' ')),
}

export function tokens(text: string, language: Language) {
  if (text.length > 32768) return [{ text, kind: '' }]
  const pattern = language === 'cpp'
    ? /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\b\w+\b/g
    : /#[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\b\w+\b/g
  const result: { text: string; kind: string }[] = []
  let cursor = 0
  for (const match of text.matchAll(pattern)) {
    const word = match[0]
    const kind = /^[#/]/.test(word) ? 'comment' : /^['"]/.test(word) ? 'string'
      : /^\d/.test(word) ? 'number' : keywords[language].has(word) ? 'keyword' : ''
    if (!kind) continue
    if (match.index > cursor) result.push({ text: text.slice(cursor, match.index), kind: '' })
    result.push({ text: word, kind })
    cursor = match.index + word.length
  }
  if (cursor < text.length) result.push({ text: text.slice(cursor), kind: '' })
  return result
}
