import { useCallback, useEffect, useState } from 'react'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { MetricCard } from '../../../shared/components/MetricCard.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { PublishedResultPanel } from './components/PublishedResultPanel.tsx'
import { SubmissionPreviewPanel } from './components/SubmissionPreviewPanel.tsx'
import { useAuth } from '../../auth/useAuth.ts'
import { getAssignment, listAssignments } from '../assignments/assignment.api.ts'
import { getMySubmission } from '../submissions/submission.api.ts'
import { submissionStatusLabel, submissionStatusTone } from '../submissions/submissionPresentation.ts'
import { loadStudentResultRows, type StudentResultRow } from './studentResultsPresentation.ts'

export function MyResultsPage() {
  const { mode, accessToken } = useAuth()
  const [rows, setRows] = useState<StudentResultRow[]>([])
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadResults = useCallback(async (token: string) => {
    setLoading(true)
    setError(null)
    try {
      const firstPage = await listAssignments(token, 1, 100)
      const assignments = [...firstPage.assignments]
      for (let page = 2; page <= firstPage.pagination.total_pages; page += 1) {
        const nextPage = await listAssignments(token, page, 100)
        assignments.push(...nextPage.assignments)
      }

      const resultRows: StudentResultRow<(typeof assignments)[number]>[] = []
      for (let index = 0; index < assignments.length; index += 8) {
        resultRows.push(...await loadStudentResultRows(
          assignments.slice(index, index + 8),
          assignment => getMySubmission(token, assignment.id),
          async assignment => (await getAssignment(token, assignment.id)).rubric,
        ))
      }
      setRows(resultRows)
      setSelectedAssignmentId(resultRows.find(row => row.submission?.result)?.assignment.id
        ?? resultRows.find(row => row.submission)?.assignment.id
        ?? resultRows[0]?.assignment.id
        ?? null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load your results.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (mode === 'api' && accessToken) void loadResults(accessToken)
    else setLoading(false)
  }, [accessToken, loadResults, mode])

  const publishedCount = rows.filter(row => row.submission?.processing_status === 'PUBLISHED').length
  const processingCount = rows.filter(row => row.submission && !['PUBLISHED', 'PROCESSING_ERROR'].includes(row.submission.processing_status)).length
  const columns: DataColumn<StudentResultRow>[] = [
    { key: 'assignment', label: 'Assignment', render: row => <><strong>{row.assignment.title}</strong><span className="table-subtext">{row.assignment.language === 'cpp' ? 'C++' : 'Python'}</span></> },
    { key: 'status', label: 'Status', render: row => row.submissionError
      ? <StatusBadge tone="danger">Status unavailable</StatusBadge>
      : row.submission
      ? <StatusBadge tone={submissionStatusTone(row.submission.processing_status)}>{submissionStatusLabel(row.submission.processing_status)}</StatusBadge>
      : <StatusBadge tone="neutral">Not submitted</StatusBadge> },
    { key: 'score', label: 'Final score', render: row => row.submissionError ? 'Unavailable'
      : row.submission?.result ? `${row.submission.result.final_score} / 10` : '—' },
    { key: 'action', label: '', className: 'table-action', render: row => <button aria-pressed={selectedAssignmentId === row.assignment.id} className="text-link" onClick={() => setSelectedAssignmentId(row.assignment.id)} type="button">Preview</button> },
  ]
  const selectedRow = rows.find(row => row.assignment.id === selectedAssignmentId) ?? null

  if (mode !== 'api' || !accessToken) return <><PageHeader eyebrow="Student workspace" title="My result" /><FeedbackState kind="error" title="Backend sign-in required" message="Sign in with a Student account using the backend API." /></>
  if (loading) return <><PageHeader eyebrow="Student workspace" title="My result" /><FeedbackState kind="loading" title="Loading your results" message="Checking submission status for your joined assignments." /></>
  if (error) return <><PageHeader eyebrow="Student workspace" title="My result" /><FeedbackState kind="error" title="Results could not be loaded" message={error} action={{ label: 'Try again', onClick: () => void loadResults(accessToken) }} /></>

  return <>
    <PageHeader eyebrow="Student workspace" title="My result" description="Submission status and published results for your assignments." />
    <div className="metric-grid metric-grid-three"><MetricCard label="Assignments" value={rows.length} detail="Joined assignments" /><MetricCard label="Processing" value={processingCount} detail="Awaiting a published result" tone="accent" /><MetricCard label="Published" value={publishedCount} detail="Final results available" /></div>
    <Panel title="My submissions and results" description="Results appear after the lecturer publishes them.">
      <DataTable columns={columns} emptyTitle="No joined assignments" emptyMessage="Join an assignment to see its submission status and result here." getRowKey={row => row.assignment.id} rows={rows} />
    </Panel>
    <SubmissionPreviewPanel assignment={selectedRow?.assignment ?? null} submission={selectedRow?.submission ?? null} error={selectedRow?.submissionError ?? null} />
    <PublishedResultPanel assignment={selectedRow?.assignment ?? null} submission={selectedRow?.submission ?? null} rubric={selectedRow?.rubric ?? null} rubricError={selectedRow?.rubricError ?? null} />
  </>
}
