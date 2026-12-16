import { Panel } from '../../../shared/components/Panel.tsx'
import type { Source } from '../../../shared/api/source.ts'
import type { Similarity } from './review.api.ts'
import { MatchedCodeViewer } from './components/MatchedCodeViewer.tsx'

export function Evidence({ similarity, source }: { similarity: Similarity | null; source: Source | null }) {
  const report = similarity?.report_url
  const ranges = similarity?.matched_lines.map(range => ({
    start_line: range.from_line, end_line: range.to_line, reason: 'Similarity match',
  })) ?? []
  return (
    <>
      <Panel title="Similarity" description="Use this signal for human review. A match alone does not establish misconduct.">
        {similarity ? (
          <>
            <p className={similarity.risk_level.toLowerCase() === 'high' ? 'risk-banner' : 'body-copy'}>
              {similarity.risk_level.toUpperCase()} risk · {similarity.max_similarity}% maximum similarity
            </p>
            {similarity.ai_explanation && <p className="body-copy">{similarity.ai_explanation}</p>}
            {report && /^https?:\/\//i.test(report) && (
              <a className="text-link" href={report} target="_blank" rel="noreferrer">Open report ↗</a>
            )}
          </>
        ) : <p className="body-copy">No similarity result available.</p>}
      </Panel>
      {source ? <MatchedCodeViewer detail={{
        filename: source.original_filename, source: source.source_code, language: source.language,
      }} ranges={ranges} /> : <p role="alert">Source unavailable. Refresh to try again.</p>}
    </>
  )
}
