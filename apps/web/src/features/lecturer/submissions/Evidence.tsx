import { Panel } from '../../../shared/components/Panel.tsx'
import type { Source } from '../../../shared/api/source.ts'
import type { ReviewDetail, Similarity } from './review.api.ts'
import { scanLabel, verifiedRanges } from '../similarity.ts'
import { MatchedCodeViewer } from './components/MatchedCodeViewer.tsx'

type Props = { similarity: Similarity | null; source: Source | null; jobs?: ReviewDetail['jobs']; blocker?: string }

export function Evidence({ similarity, source, jobs = [], blocker }: Props) {
  const label = scanLabel(similarity, jobs, blocker)
  const verified = verifiedRanges(similarity, source?.source_code)
  const ranges = verified?.map(range => ({
    start_line: range.from_line, end_line: range.to_line, reason: 'Similarity match',
  })) ?? []
  return (
    <>
      <Panel title="Similarity" description="Use this signal for human review. A match alone does not establish misconduct.">
        <p className={label === 'High' || label === 'Scan failed' ? 'risk-banner' : 'body-copy'}>
          {label}{similarity && label !== 'Scan failed' && similarity.max_similarity && ' · ' + similarity.max_similarity + '% maximum similarity'}
        </p>
        {similarity && source && !verified && <p role="alert">Matched lines could not be verified against this file.</p>}
        {similarity?.ai_explanation && <p className="body-copy">{similarity.ai_explanation}</p>}
        {similarity?.report_url && <p className="body-copy">Report unavailable until access is approved.</p>}
      </Panel>
      {source ? <MatchedCodeViewer detail={{
        filename: source.original_filename, source: source.source_code, language: source.language,
      }} ranges={ranges} /> : <p role="alert">Source unavailable. Refresh to try again.</p>}
    </>
  )
}
