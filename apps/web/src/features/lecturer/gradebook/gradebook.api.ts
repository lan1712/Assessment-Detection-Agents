import { apiRequest } from '../../../shared/api/client.ts'
import type { GradebookRow } from '../lecturer.types.ts'
import { listAllAssignments } from '../assignments/assignment.api.ts'
import { riskLabel } from '../similarity.ts'

export type Sandbox = { verdict: string; passed_count: number; total_count: number }
type Entry = {
  submission: { id: string; assignment_id: string }
  display_name: string
  student_code: string
  provenance: { source_mode: string } | null
  risk_level: string | null
  assessment_blocker: { code: string } | null
  sandbox: Sandbox | null
  ai_score: string | null
  final_score: string | null
  publication_status: string
}

export async function gradebookAssignments(token: string) {
  const { assignments } = await listAllAssignments(token)
  return assignments.filter(item => item.status !== 'DRAFT')
}

export async function gradebook(token: string, assignment: string, title: string, signal?: AbortSignal): Promise<GradebookRow[]> {
  const rows: GradebookRow[] = []
  const path = '/api/v1/assignments/' + encodeURIComponent(assignment) + '/gradebook'
  let pages = 1
  for (let page = 1; page <= pages; page++) {
    signal?.throwIfAborted()
    const result = await apiRequest<{ success: boolean; data: Entry[]; pagination: { total_pages: number } }>(
      path + '?page=' + page + '&limit=100', { token, signal },
    )
    if (!result?.success || !Array.isArray(result.data) || !Number.isSafeInteger(result.pagination?.total_pages)) {
      throw new Error('Invalid gradebook response.')
    }
    if (page === 1) pages = result.pagination.total_pages
    for (const row of result.data) {
      if (row.submission.assignment_id !== assignment) throw new Error('Unexpected assignment in gradebook.')
      rows.push({
        mockEvidence: row.provenance?.source_mode === 'MOCK',
        blocked: Boolean(row.assessment_blocker),
        id: row.submission.id, assignmentTitle: title, learner: row.student_code + ' · ' + row.display_name,
        verdict: row.sandbox?.verdict ?? 'Pending',
        tests: row.sandbox ? row.sandbox.passed_count + '/' + row.sandbox.total_count : '—',
        risk: riskLabel(row.risk_level, row.assessment_blocker?.code), aiScore: row.ai_score, finalScore: row.final_score,
        publication: row.publication_status === 'PUBLISHED' ? 'Published'
          : row.publication_status === 'PENDING_REVIEW' ? 'Pending review' : 'Unpublished',
      })
    }
  }
  return rows
}
