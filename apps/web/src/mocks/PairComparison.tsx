import type { LecturerSubmissionDetail, MockSimilarityReport } from '../features/lecturer/submissions/submissionReview.types.ts'
import { comparisonReferences } from './fixtures/submissionReviews.ts'
import { labels, type Language } from './languages.ts'
import './pairComparison.css'

type Side = { name: string; lines: string[]; ranges: [number, number][] }
type Pair = { left: Side; right: Side; percent: number; language: Language }

function valid({ name, lines, ranges }: Side) {
  return name.trim() && ranges.length && ranges.every(([start, end]) =>
    Number.isInteger(start) && Number.isInteger(end) && start > 0 && start <= end && end <= lines.length)
}

function CodeSide({ name, lines, ranges }: Side) {
  return <figure>
    <figcaption><strong>{name}</strong>
      <span>Lines {ranges.map(([a, b]) => a === b ? a : a + '–' + b).join(', ')}</span>
    </figcaption>
    <pre tabIndex={0} aria-label={name}><code>{lines.map((line, i) => {
      const Tag = ranges.some(([a, b]) => a <= i + 1 && i + 1 <= b) ? 'mark' : 'span'
      return <Tag key={i}><small aria-hidden="true">{i + 1}</small>{line}</Tag>
    })}</code></pre>
  </figure>
}

export function PairComparison({ left, right, percent, language }: Pair) {
  if (!valid(left) || !valid(right) || left.name === right.name ||
      !Number.isFinite(percent) || percent < 0 || percent > 100) {
    return <p>Comparison unavailable. Check the mock evidence.</p>
  }
  return <details className="mock-pair" open>
    <summary><strong>{percent}%</strong> · {left.name} vs {right.name}</summary>
    <p>{labels[language]} example, not the submitted code. The highlighted lines and percentage are simulated, not proof of copying.</p>
    <div className="mock-pair-sides"><CodeSide {...left} /><CodeSide {...right} /></div>
  </details>
}

const examples = {
  python: ['a, b = -3, 5', 'total = a + b', 'print(total)'],
  cpp: ['int a = -3, b = 5;', 'int total = a + b;', 'std::cout << total;'],
}
export const mockOverlap = { low: 12, medium: 43, high: 87 }

export function GradePair({ name, language, risk }: {
  name: string; language: Language; risk: keyof typeof mockOverlap
}) {
  const lines = examples[language]
  const start = risk === 'high' ? 1 : risk === 'medium' ? 2 : 3
  const peer = [language === 'cpp' ? '// Sum' : '# Sum', ...lines]
  if (risk !== 'high') peer[1] = language === 'cpp' ? 'int a = 2, b = 7;' : 'a, b = 2, 7'
  if (risk === 'low') peer[2] = language === 'cpp' ? 'int total = b - a;' : 'total = b - a'
  return <PairComparison language={language} percent={mockOverlap[risk]}
    left={{ name: name + ' (sample)', lines, ranges: [[start, 3]] }}
    right={{ name: 'REF-' + language.toUpperCase() + '-' + risk.toUpperCase(), lines: peer, ranges: [[start + 1, 4]] }} />
}

export function ReportPair({ detail, report }: {
  detail: LecturerSubmissionDetail; report: MockSimilarityReport | null
}) {
  if (!report || report.submission_id !== detail.submission_id || report.similarity_percent === null ||
      !report.compared_with || detail.language !== 'cpp') return null
  const reference = comparisonReferences[report.submission_id]
  if (!reference || reference.name !== report.compared_with || reference.ranges.length !== report.matched_ranges.length) return null
  return <PairComparison language={detail.language} percent={report.similarity_percent}
    left={{ name: detail.learner_label, lines: detail.source.split(/\r?\n/),
      ranges: report.matched_ranges.map(r => [r.start_line, r.end_line]) }}
    right={reference} />
}
