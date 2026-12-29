import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
import { Panel } from '../../../../shared/components/Panel.tsx'
import type { LecturerSubmissionDetail, SimilarityRange } from '../submissionReview.types.ts'
import { validRange } from '../../similarity.ts'

export function MatchedCodeViewer({ detail, ranges: input, codeId = 'matched-code', title = 'Source and matched lines' }: { codeId?: string; title?: string; detail: Pick<LecturerSubmissionDetail, 'filename' | 'source'> & { language: string }; ranges: SimilarityRange[] }) {
  const { ui } = useLanguage()
  const lines = detail.source.replace(/\n$/, '').split(/\r?\n/)
  const ranges = input.filter(range => validRange({ from_line: range.start_line, to_line: range.end_line }, lines.length))
  const matchedLines = new Set<number>()
  for (const range of ranges) for (let line = range.start_line; line <= range.end_line; line += 1) matchedLines.add(line)

  return <Panel title={title} description={ui('Read-only preview. No code is executed.')} className="code-panel">
    <div className="code-toolbar"><span>{detail.filename}</span><span>{detail.language.toUpperCase()}</span></div>
    <pre id={codeId} className="matched-code-lines"><code>{lines.map((line, index) => <span className={`source-line${matchedLines.has(index + 1) ? ' is-matched' : ''}`} key={index}><span className="line-number" aria-hidden="true">{index + 1}</span><span className="line-code">{line || ' '}</span></span>)}</code></pre>
    <div className="matched-range-list"><strong>{ui('Matched ranges')}</strong>{ranges.length ? <ul>{ranges.map(range => <li key={`${range.start_line}-${range.end_line}`}>{ui('Lines')} {range.start_line}–{range.end_line}: {range.reason}</li>)}</ul> : <p>{ui('No verified ranges to display.')}</p>}</div>
  </Panel>
}
