import type { StatusTone } from '../../../shared/components/StatusBadge.tsx'
import type { GradebookRow, JobRow } from '../lecturer.types.ts'
import { jobLabel, jobTone, latestJobs } from '../lecturerPresentation.ts'
import { evidenceSummary } from '../submissions/evidenceSummary.ts'
import type { ReviewDetail } from '../submissions/review.api.ts'

export function monitorState(row: GradebookRow) {
  if (row.publication === 'Published') return 'Published'
  return row.blocked || row.risk === 'Scan failed' ? 'Blocked' : row.publication
}

export const filters = ['All', 'Unpublished', 'Blocked', 'Pending review', 'Published'] as const
export type MonitorFilter = typeof filters[number]

export function monitorRows(rows: GradebookRow[], search: string, filter: MonitorFilter) {
  const query = search.trim().toLocaleLowerCase()
  return rows.filter(row => (filter === 'All' || monitorState(row) === filter) &&
    row.learner.toLocaleLowerCase().includes(query))
}

type Step = { title: string; status: string; tone: StatusTone; description: string }

export function timeline(detail: ReviewDetail, beforeDeadline: boolean): Step[] {
  const latest = latestJobs(detail)
  const evidence = evidenceSummary(detail, beforeDeadline)
  const { evaluation, assessment_blocker: blocker } = detail
  const published = evaluation?.publication_status === 'PUBLISHED'
  const pending = evaluation?.publication_status === 'PENDING_REVIEW'
  function stage(key: JobRow['stage'], title: string, description: string, result: boolean): Step {
    const job = latest.get(key)
    if (key === 'SIMILARITY' && evidence.similarity === 'Scan failed')
      return { title, description, status: 'Failed', tone: 'danger' }
    if (key === 'ASSESS' && blocker && !job && !result)
      return { title, description, status: 'Blocked', tone: 'danger' }
    if (job) return { title, description: description === jobLabel(job.state) ? '' : description,
      status: jobLabel(job.state), tone: jobTone(job.state) }
    return { title, description, status: result ? 'Result available' : 'No result', tone: result ? 'positive' : 'neutral' }
  }
  return [
    { title: 'Submission', status: 'Received', tone: 'positive', description: detail.submission?.original_filename ?? '' },
    stage('JUDGE', 'Judge / Sandbox', evidence.judge, Boolean(detail.sandbox)),
    stage('STATIC', 'Static analysis', evidence.staticAnalysis, Boolean(detail.code_metrics)),
    stage('SIMILARITY', 'Similarity', evidence.similarity, Boolean(detail.similarity)),
    stage('ASSESS', 'AI assessment', evaluation ? '' : evidence.message, Boolean(evaluation)),
    { title: 'Lecturer review', status: published ? 'Reviewed' : pending ? 'Pending review' : 'Not ready',
      tone: published ? 'positive' : pending ? 'pending' : 'neutral', description: evaluation?.review_event?.decision ?? '' },
    { title: 'Publication', status: published ? 'Published' : 'Not published', tone: published ? 'positive' : 'neutral',
      description: published ? 'The student can view the result.' : 'The student cannot see the grade yet.' },
  ]
}
