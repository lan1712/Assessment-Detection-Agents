import { StatusBadge } from '../../../../shared/components/StatusBadge.tsx'
import type { MockSimilarityReport } from '../submissionReview.types.ts'

export function SimilarityReport({ report }: { report: MockSimilarityReport | null }) {
  if (!report) return <section className="risk-banner"><strong>Similarity unavailable</strong><span>No similarity report is present in this synthetic preview.</span></section>
  return <section className={`risk-banner similarity-banner similarity-${report.risk === 'No result' ? 'none' : report.risk.toLowerCase()}`}>
    <div className="similarity-banner-heading"><div><strong>{report.risk === 'No result' ? 'No similarity result' : `Similarity signal · ${report.risk} review`}</strong><span>{report.similarity_percent === null ? 'No score available' : `${report.similarity_percent}% synthetic overlap`}</span></div><StatusBadge tone={report.risk === 'High' ? 'danger' : report.risk === 'Medium' ? 'pending' : report.risk === 'Low' ? 'info' : 'neutral'}>{report.report_reference}</StatusBadge></div>
    <p>{report.explanation}</p>
    {report.compared_with && <span className="similarity-reference">Compared with: {report.compared_with}</span>}
    <a className="text-link similarity-report-link" href="#matched-code">View highlighted lines in mock report ↓</a>
  </section>
}
