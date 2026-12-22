import type { GradebookRow } from './lecturer.types.ts'
import type { Evaluation, LineRange, ReviewDetail, Similarity } from './submissions/review.api.ts'

const scanFailures = new Set(['SCAN_FAILED', 'SCAN_TIMEOUT', 'SCAN_REJECTED', 'SCAN_POLL_FAILED', 'SCAN_POST_UNKNOWN', 'INVALID_SCAN'])

export function riskLabel(value: string | null, blocker?: string): GradebookRow['risk'] {
  if (blocker && scanFailures.has(blocker)) return 'Scan failed'
  if (value == null) return 'No result'
  switch (typeof value === 'string' && value.toLowerCase()) {
    case 'high': return 'High'
    case 'medium': return 'Medium'
    case 'low': return 'Low'
    default: return 'Unknown'
  }
}

export function scanLabel(scan: Similarity | null, jobs: ReviewDetail['jobs'], blocker?: string) {
  const risk = riskLabel(scan?.risk_level ?? null, blocker)
  if (risk === 'Scan failed') return risk
  if (scan) {
    if (risk === 'Low' && /^0(?:\.0+)?$/.test(scan.max_similarity)
      && Array.isArray(scan.matched_lines) && scan.matched_lines.length === 0) return 'No matches'
    return risk
  }
  // Older failed jobs may have been retried. No job is not proof of a clean scan.
  const latest = jobs.filter(job => job.stage === 'SIMILARITY').sort((a, b) => b.generation - a.generation)[0]
  switch (latest?.state) {
    case 'FAILED': return 'Scan failed'
    case 'PENDING_DISPATCH':
    case 'QUEUED': return 'Not scanned'
    case 'RUNNING': return 'Scanning'
    case 'RETRY_WAIT': return 'Waiting for retry'
    default: return 'No result'
  }
}

export function validRange(range: LineRange, count: number) {
  return Number.isSafeInteger(range?.from_line) && Number.isSafeInteger(range?.to_line)
    && range.from_line >= 1 && range.from_line <= range.to_line && range.to_line <= count
}

type ScanEvidence = Pick<Similarity, 'risk_level' | 'matched_lines' | 'max_similarity'>

export function verifiedRanges(scan: ScanEvidence | null, source?: string) {
  if (!source || !Array.isArray(scan?.matched_lines)) return null
  // Same line numbering as the worker: a final newline does not create another line.
  const count = source.replace(/\n$/, '').split('\n').length
  return scan.matched_lines.every(range => validRange(range, count)) ? scan.matched_lines : null
}

export function publicationBlock(questions: Evaluation['viva_questions'], scan: ScanEvidence | null, source?: string) {
  if (!source) return 'Source unavailable. Refresh the review.'
  const risk = riskLabel(scan?.risk_level ?? null)
  if (!scan || !['Low', 'Medium', 'High'].includes(risk)
    || typeof scan.max_similarity !== 'string' || !/^\d+(?:\.\d+)?$/.test(scan.max_similarity)
    || Number(scan.max_similarity) > 100) return 'A valid similarity result is required.'
  const ranges = verifiedRanges(scan, source)
  if (!ranges) return 'The matched lines are missing or outside this file.'
  if (risk !== 'High') return null
  if (!ranges.length) return 'High risk requires matched lines in this file.'
  if (!Array.isArray(questions) || ![2, 3].includes(questions.length)) return 'High risk requires 2–3 Viva questions.'
  for (const item of questions) {
    if (typeof item?.question !== 'string' || !item.question.trim()
      || typeof item.expected_answer !== 'string' || !item.expected_answer.trim()
      || !Array.isArray(item.evidence_lines) || !item.evidence_lines.length
      || !item.evidence_lines.every(line => ranges.some(range =>
        validRange(line, range.to_line) && line.from_line >= range.from_line))) {
      return 'Each Viva question needs an expected answer and evidence inside a matched range.'
    }
  }
  return null
}
