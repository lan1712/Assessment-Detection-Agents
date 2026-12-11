import { validateScanResponse } from '../../../mock-similarity/similarity-contract.mjs'

// Fixture-only projection. The caller supplies the source belonging to the selected submission.
export function similarityForViva(job, scan, submissionId, source) {
  if (job?.state !== 'DONE' || !job.scan_id || !Array.isArray(job.submission_ids)
      || !job.submission_ids.includes(submissionId) || scan?.status !== 'done') {
    throw new Error('No completed scan for this submission')
  }
  validateScanResponse(scan, job.scan_id, job.submission_ids)
  const row = scan.results.find(item => item.submission_id === submissionId)
  if (typeof source !== 'string' || !source.trim()) throw new Error('Source required')
  const lines = source.split(/\r\n|\r|\n/)
  if (lines.at(-1) === '') lines.pop()
  if (row.risk_level === 'high' && !row.matched_lines.length) throw new Error('Missing matched lines')
  if (row.matched_lines.some(span => span.to_line > lines.length)) throw new Error('Match exceeds source')
  return {risk_level: row.risk_level,
          matched_lines: row.matched_lines.map(({from_line, to_line}) => ({from_line, to_line}))}
}
