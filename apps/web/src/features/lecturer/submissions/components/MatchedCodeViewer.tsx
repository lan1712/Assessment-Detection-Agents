import { Panel } from '../../../../shared/components/Panel.tsx'
import type { LecturerSubmissionDetail, SimilarityRange } from '../submissionReview.types.ts'

export function MatchedCodeViewer({ detail, ranges }: { detail: LecturerSubmissionDetail; ranges: SimilarityRange[] }) {
  const lines = detail.source.split(/\r?\n/)
  const matchedLines = new Set<number>()
  for (const range of ranges) for (let line = range.start_line; line <= range.end_line; line += 1) matchedLines.add(line)

  return <Panel title="Source and matched lines" description="Synthetic source only · no submitted code is executed." className="code-panel">
    <div className="code-toolbar"><span>{detail.filename}</span><span>{detail.language.toUpperCase()} · synthetic preview</span></div>
    <pre id="matched-code" className="matched-code-lines"><code>{lines.map((line, index) => <span className={`source-line${matchedLines.has(index + 1) ? ' is-matched' : ''}`} key={index}><span className="line-number" aria-hidden="true">{index + 1}</span><span className="line-code">{line || ' '}</span></span>)}</code></pre>
    <div className="matched-range-list"><strong>Matched ranges</strong>{ranges.length ? <ul>{ranges.map(range => <li key={`${range.start_line}-${range.end_line}`}>Lines {range.start_line}–{range.end_line}: {range.reason}</li>)}</ul> : <p>No matched line ranges in this synthetic report.</p>}</div>
  </Panel>
}
