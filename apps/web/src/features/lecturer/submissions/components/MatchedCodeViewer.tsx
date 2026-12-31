import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
import { Panel } from '../../../../shared/components/Panel.tsx'
import type { LecturerSubmissionDetail, SimilarityRange } from '../submissionReview.types.ts'
import { validRange } from '../../similarity.ts'

export function MatchedCodeViewer({ detail, ranges: input, purpose, codeId = 'matched-code', title = 'Source and matched lines' }: { purpose?: 'oral' | 'comparison' | 'source'; codeId?: string; title?: string; detail: Pick<LecturerSubmissionDetail, 'filename' | 'source'> & { language: string }; ranges: SimilarityRange[] }) {
  const { ui, language } = useLanguage()
  const lines = detail.source.replace(/\n$/, '').split(/\r?\n/)
  const ranges = input.filter(range => validRange({ from_line: range.start_line, to_line: range.end_line }, lines.length))
  const matchedLines = new Map<number, number>()
  ranges.forEach((range, group) => {
    for (let line = range.start_line; line <= range.end_line; line += 1) matchedLines.set(line, group)
  })
  const rangeLabel = purpose === 'oral'
    ? (language === 'vi' ? 'Dòng minh chứng' : 'Evidence lines')
    : ui('Matched ranges')

  return <Panel title={title} description={ui('Read-only preview. No code is executed.')} className="code-panel">
    <div className="code-toolbar"><span>{detail.filename}</span><span>{detail.language.toUpperCase()}</span></div>
    <pre tabIndex={0} aria-label={title} id={codeId} className="matched-code-lines"><code>{lines.map((line, index) => <span data-region={purpose === 'comparison' && matchedLines.has(index + 1) ? matchedLines.get(index + 1)! % 2 : undefined} className={`source-line${matchedLines.has(index + 1) ? ' is-matched' : ''}`} key={index}><span className="line-number" aria-hidden="true">{index + 1}</span><span className="line-code">{line || ' '}</span></span>)}</code></pre>
    {purpose !== 'source' && <div className="matched-range-list"><strong>{rangeLabel}</strong>{ranges.length ? <ul>{ranges.map((range, i) => <li key={`${range.start_line}-${range.end_line}-${i}`}>{ui('Lines')} {range.start_line}–{range.end_line}: {range.reason}</li>)}</ul> : <p>{ui('No verified ranges to display.')}</p>}</div>}
  </Panel>
}
