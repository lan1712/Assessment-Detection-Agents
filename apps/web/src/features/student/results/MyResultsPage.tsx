import { useCallback, useEffect, useState } from 'react'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { Link, useParams } from 'react-router'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { MetricCard } from '../../../shared/components/MetricCard.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { PublishedResultPanel } from './components/PublishedResultPanel.tsx'
import { SubmissionPreviewPanel } from './components/SubmissionPreviewPanel.tsx'
import { useAuth } from '../../auth/useAuth.ts'
import { getAssignment } from '../assignments/assignment.api.ts'
import { getMySubmission, refreshKnownSubmission } from '../submissions/submission.api.ts'
import { submissionDelay, submissionStatusLabel, submissionStatusTone } from '../submissions/submissionPresentation.ts'
import { usePolling } from '../../../shared/usePolling.ts'
import { RefreshStatus } from '../../../shared/components/RefreshStatus.tsx'
import { loadResultsPage, type StudentResultRow } from './studentResultsPresentation.ts'

function ResultRefresh({ row, token, update }: { row: StudentResultRow; token: string; update: (row: StudentResultRow) => void }) {
  const id = row.assignment.id
  const polling = usePolling(token, id, submissionDelay(row.submission?.processing_status), async signal => {
    const submission = row.submission
      ? await refreshKnownSubmission(token, id, row.submission.submission.id, signal)
      : await getMySubmission(token, id, signal)
    return { ...row, submission, submissionError: null }
  }, update)
  return <RefreshStatus {...polling} compact />
}

export function MyResultsPage() {
  const { assignmentId } = useParams()
  return <ResultsWorkspace key={assignmentId} assignmentId={assignmentId} />
}

function ResultsWorkspace({ assignmentId }: { assignmentId?: string }) {
  const { mode, accessToken } = useAuth()
  const [rows, setRows] = useState<StudentResultRow[]>([])
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [requestedPage, setRequestedPage] = useState(1)
  const [pagination, setPagination] = useState({ total: 0, total_pages: 0, page: 1 })
  const { page } = pagination
  const [revision, setRevision] = useState(0)
  const loadResults = useCallback(async (token: string, signal: AbortSignal) => {
    setLoading(true)
    setError(null)
    try {
      if (assignmentId) {
        const [detail, submission] = await Promise.all([
          getAssignment(token, assignmentId, signal), getMySubmission(token, assignmentId, signal),
        ])
        if (signal.aborted) return
        if (detail.assignment.id !== assignmentId || (submission && submission.submission.assignment_id !== assignmentId)) {
          throw new Error('Result does not belong to this assignment.')
        }
        setRows([{ assignment: detail.assignment, submission, submissionError: null, rubric: detail.rubric, rubricError: null }])
        setSelectedAssignmentId(assignmentId)
        return
      }
      const { rows: resultRows, pagination, page } = await loadResultsPage(token, requestedPage, signal)
      if (signal.aborted) return
      setPagination({ ...pagination, page })
      setRows(resultRows)
      setSelectedAssignmentId(resultRows.find(row => row.submission?.result)?.assignment.id
        ?? resultRows.find(row => row.submission)?.assignment.id
        ?? resultRows[0]?.assignment.id
        ?? null)
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load your results.')
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }, [requestedPage, assignmentId])

  useEffect(() => {
    const controller = new AbortController()
    if (mode === 'api' && accessToken) void loadResults(accessToken, controller.signal)
    else setLoading(false)
    return () => controller.abort()
  }, [accessToken, loadResults, mode, revision])

  const publishedCount = rows.filter(row => row.submission?.processing_status === 'PUBLISHED').length
  const processingCount = rows.filter(row => row.submission && !['PUBLISHED', 'PROCESSING_ERROR'].includes(row.submission.processing_status)).length
  const columns: DataColumn<StudentResultRow>[] = [
    { key: 'assignment', label: 'Assignment', render: row => <><strong>{row.assignment.title}</strong><span className="table-subtext">{row.assignment.language === 'cpp' ? 'C++' : 'Python'}</span></> },
    { key: 'status', label: 'Status', render: row => <>{row.submissionError
      ? <StatusBadge tone="danger">Status unavailable</StatusBadge>
      : row.submission
      ? <StatusBadge tone={submissionStatusTone(row.submission.processing_status)}>{submissionStatusLabel(row.submission.processing_status)}</StatusBadge>
      : <StatusBadge tone="neutral">Not submitted</StatusBadge>}
      {accessToken && (row.submissionError || (row.submission && row.submission.processing_status !== 'PUBLISHED')) &&
        <ResultRefresh token={accessToken} row={row} update={next => setRows(current =>
          current.map(item => item.assignment.id === next.assignment.id ? next : item))} />}
    </> },
    { key: 'score', label: 'Final score', render: row => row.submissionError ? 'Unavailable'
      : row.submission?.processing_status === 'PUBLISHED' && row.submission.result ? `${row.submission.result.final_score} / 10` : '—' },
    { key: 'action', label: '', className: 'table-action', render: row => <button aria-pressed={selectedAssignmentId === row.assignment.id} className="text-link" onClick={() => setSelectedAssignmentId(row.assignment.id)} type="button">Preview</button> },
  ]
  const selectedRow = rows.find(row => row.assignment.id === selectedAssignmentId) ?? null

  const needsRubric = selectedRow?.submission?.result?.criterion_scores?.length
    && !selectedRow.rubric && !selectedRow.rubricError ? selectedRow.assignment.id : null
  useEffect(() => {
    if (!accessToken || !needsRubric || loading || error) return
    const controller = new AbortController()
    function update(change: Partial<StudentResultRow>) {
      if (!controller.signal.aborted) setRows(current => current.map(row =>
        row.assignment.id === needsRubric ? { ...row, ...change } : row))
    }
    void getAssignment(accessToken, needsRubric, controller.signal)
      .then(detail => update({ rubric: detail.rubric }))
      .catch(() => update({ rubricError: 'Could not load rubric labels.' }))
    return () => controller.abort()
  }, [accessToken, needsRubric, loading, error])

  function changePage(next: number) {
    setLoading(true)
    setRows([])
    setSelectedAssignmentId(null)
    setRequestedPage(next)
  }

  if (mode !== 'api' || !accessToken) return <><PageHeader eyebrow="Student workspace" title="My result" /><FeedbackState kind="error" title="Backend sign-in required" message="Sign in with a Student account using the backend API." /></>
  if (loading) return <><PageHeader eyebrow="Student workspace" title="My result" /><FeedbackState kind="loading" title="Loading your results" message="Checking submission status for your joined assignments." /></>
  if (error) return <><PageHeader eyebrow="Student workspace" title="My result" /><FeedbackState kind="error" title="Results could not be loaded" message={error} action={{ label: 'Try again', onClick: () => setRevision(n => n + 1) }} /></>

  if (assignmentId && selectedRow) return <>
    <PageHeader eyebrow="Student workspace" title={selectedRow.assignment.title}
      action={<Link className="button button-secondary" to="/student/results">All results</Link>} />
    {selectedRow.submission && selectedRow.submission.processing_status !== 'PUBLISHED' &&
      <ResultRefresh row={selectedRow} token={accessToken} update={next => setRows([next])} />}
    <SubmissionPreviewPanel assignment={selectedRow.assignment} submission={selectedRow.submission} />
    <PublishedResultPanel assignment={selectedRow.assignment} submission={selectedRow.submission} rubric={selectedRow.rubric} rubricError={selectedRow.rubricError} />
  </>

  return <>
    <PageHeader eyebrow="Student workspace" title="My result" description="Submission status and published results for your assignments." />
    <div className="metric-grid metric-grid-three"><MetricCard label="Assignments" value={pagination.total} detail="All joined assignments" /><MetricCard label="Processing" value={processingCount} detail="On this page" tone="accent" /><MetricCard label="Published" value={publishedCount} detail="On this page" /></div>
    <Panel title="My submissions and results" description="Results appear after the lecturer publishes them.">
      <DataTable columns={columns} emptyTitle="No joined assignments" emptyMessage="Join an assignment to see its submission status and result here." getRowKey={row => row.assignment.id} rows={rows} />
      {pagination.total_pages > 1 && <nav aria-label="Result pages" className="form-actions">
        <button type="button" className="button button-secondary" disabled={page <= 1} onClick={() => changePage(page - 1)}>Previous</button>
        <span aria-live="polite">Page {page} of {pagination.total_pages}</span>
        <button type="button" className="button button-secondary" disabled={page >= pagination.total_pages} onClick={() => changePage(page + 1)}>Next</button>
      </nav>}
    </Panel>
    <SubmissionPreviewPanel assignment={selectedRow?.assignment ?? null} submission={selectedRow?.submission ?? null} error={selectedRow?.submissionError ?? null} />
    {selectedRow?.rubricError && <button type="button" className="text-link" onClick={() =>
      setRows(current => current.map(row => row === selectedRow ? { ...row, rubricError: null } : row))}>Retry rubric</button>}
    <PublishedResultPanel assignment={selectedRow?.assignment ?? null} submission={selectedRow?.submission ?? null} rubric={selectedRow?.rubric ?? null} rubricError={selectedRow?.rubricError ?? null} />
  </>
}
