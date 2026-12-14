import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'

const previewResult = {
  assignment: 'BT01 – Count Primes',
  score: 9.2,
  maximum: 10,
  criteria: [
    { label: 'Correctness', score: 5, maximum: 5 },
    { label: 'Efficiency', score: 2.5, maximum: 3 },
    { label: 'Code style', score: 1.7, maximum: 2 },
  ],
  feedback: 'Correct solution. Consider improving algorithm efficiency and code readability.',
}

export function MyResultsPage() {
  return <>
    <PageHeader eyebrow="Student workspace" title="My result" description="Review published assessment results and lecturer feedback." />
    <div className="risk-banner risk-banner-neutral"><strong>Synthetic preview</strong><span>Submission and results APIs are not available yet. The example below is not a result for your account.</span></div>
    <Panel title="Published result" description={previewResult.assignment} className="student-result-score">
      <span className="student-result-label">Example score</span>
      <strong>{previewResult.score.toFixed(1)} <span>/ {previewResult.maximum}</span></strong>
    </Panel>
    <Panel title="Assessment breakdown" description="Example rubric scores">
      <div className="student-result-breakdown">{previewResult.criteria.map(item => <div className="student-result-criterion" key={item.label}><div><span>{item.label}</span><strong>{item.score.toFixed(1)} / {item.maximum.toFixed(1)}</strong></div><div aria-label={`${item.label}: ${item.score} of ${item.maximum}`} className="student-result-track"><span style={{ width: `${(item.score / item.maximum) * 100}%` }} /></div></div>)}</div>
      <div className="student-result-feedback"><strong>Feedback</strong><p>{previewResult.feedback}</p></div>
    </Panel>
  </>
}
