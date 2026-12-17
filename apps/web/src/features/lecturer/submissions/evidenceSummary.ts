import { jobLabel, latestJobs } from '../lecturerPresentation.ts'
import { scanLabel } from '../similarity.ts'
import type { ReviewDetail } from './review.api.ts'

export function evidenceSummary(detail: ReviewDetail, beforeDeadline: boolean) {
  const { sandbox, code_metrics: metrics, similarity: scan, assessment_blocker: blocker, evaluation } = detail
  const latest = latestJobs(detail)
  function missing(stage: 'JUDGE' | 'STATIC') {
    const job = latest.get(stage)
    if (!job) return 'No result reported'
    return job.state === 'SUCCEEDED' ? 'Job completed · Result unavailable' : jobLabel(job.state)
  }
  const judge = sandbox ? sandbox.verdict + ' · ' + sandbox.passed_count + '/' + sandbox.total_count + ' passed' : missing('JUDGE')
  const staticAnalysis = metrics ? [
    metrics.parse_status === 'OK' ? 'Parsed' : metrics.parse_status === 'PARTIAL' ? 'Partial analysis' : 'Parse status unavailable',
    metrics.loc != null && metrics.loc + ' lines',
    metrics.function_count != null && metrics.function_count + ' functions',
    metrics.max_loop_depth != null && 'Max loop depth: ' + metrics.max_loop_depth,
  ].filter(Boolean).join(' · ') : missing('STATIC')
  const label = scanLabel(scan, detail.jobs, blocker?.code)
  const waitingBatch = !scan && !latest.has('SIMILARITY') && !blocker && !evaluation && !latest.has('ASSESS') && beforeDeadline
  const similarity = waitingBatch ? 'Batch scan scheduled after the deadline' : label
  const failed = [...latest.values()].filter(job => job.state === 'FAILED')
  const assess = latest.get('ASSESS')
  const missingResults = [!sandbox && 'Judge', !metrics && 'Static', !scan && 'Similarity'].filter(Boolean)

  function explain() {
    if (evaluation?.publication_status === 'PUBLISHED') return 'The final score has been published.'
    if (blocker) return 'Assessment blocked: ' + blocker.code
    if (evaluation?.publication_status === 'PENDING_REVIEW') return 'Awaiting lecturer review. The student cannot see the score yet.'
    if (failed.length) return failed.map(job => job.stage).join(', ') + ' failed. Check Processing jobs.'
    if (assess) return assess.state === 'SUCCEEDED' ? 'Assessment completed. No evaluation returned yet.' : 'AI assessment: ' + jobLabel(assess.state)
    if (missingResults.length) return 'No results yet for: ' + missingResults.join(', ') + '.'
    return 'All three reports are available. Waiting for an assessment update.'
  }
  return { judge, staticAnalysis, similarity, message: explain() }
}
