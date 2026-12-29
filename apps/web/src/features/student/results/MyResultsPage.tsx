import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { formatDateTime, formatScore } from '../../../shared/display.ts'
import { useEffect, useState } from 'react'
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
import { checkedSubmission, refreshKnownSubmission } from '../submissions/submission.api.ts'
import { submissionDelay, submissionStatusLabel, submissionStatusTone } from '../submissions/submissionPresentation.ts'
import { usePolling } from '../../../shared/usePolling.ts'
import { RefreshStatus } from '../../../shared/components/RefreshStatus.tsx'
import { AssignmentSearch } from '../../../shared/assignmentSearch.tsx'
import { PagedResults } from '../../../shared/components/PagedResults.tsx'
import { useStudentWork } from '../useStudentWork.ts'
import type { StudentResultRow } from './studentResultsPresentation.ts'

import { resultFilters } from '../studentOverview.ts'

function ResultRefresh({ row, token, update }: { row: StudentResultRow; token: string; update: (row: StudentResultRow) => void }) {
  const { user } = useAuth()
  const id = row.assignment.id
  const polling = usePolling(token, id, submissionDelay(row.submission?.processing_status), async signal => {
    const submission = row.submission
      ? await refreshKnownSubmission(token, id, row.submission.submission.id, signal)
      : await checkedSubmission(token, id, signal, user?.id)
    return { ...row, submission, submissionError: null }
  }, update)
  return <RefreshStatus {...polling} compact />
}

export function MyResultsPage() {
  const { assignmentId } = useParams()
  return <ResultsWorkspace key={assignmentId} assignmentId={assignmentId} />
}

function ResultsWorkspace({ assignmentId }: { assignmentId?: string }) {
  const { ui } = useLanguage()
  const { mode, accessToken, user } = useAuth()
  const work = useStudentWork('results', !assignmentId)
  const { query, page, setRows } = work
  const { search, setSearch, status, setStatus } = query
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!assignmentId || !accessToken || mode !== 'api') return
    const controller = new AbortController()
    const { signal } = controller
    setDetailError(null)
    void Promise.all([
      getAssignment(accessToken, assignmentId, signal), checkedSubmission(accessToken, assignmentId, signal, user?.id),
    ]).then(([detail, submission]) => {
      if (signal.aborted) return
      if (detail.assignment.id !== assignmentId) throw new Error('Assignment unavailable.')
      setRows([{ assignment: detail.assignment, submission, submissionError: null, rubric: detail.rubric, rubricError: null }])
    }).catch(cause => {
      if (!signal.aborted) setDetailError(cause instanceof Error ? cause.message : 'Could not confirm your results.')
    })
    return () => controller.abort()
  }, [accessToken, assignmentId, mode, user?.id, revision, setRows])

  const rows = assignmentId ? work.rows : page.items.flatMap(item => work.checked.get(item.id) ?? [])
  const error = assignmentId ? detailError : work.error
  const loading = assignmentId ? !rows.length && !error : work.loading
  const publishedCount = rows.filter(row => row.submission?.processing_status === 'PUBLISHED').length
  const processingCount = rows.filter(row => row.submission && !['PUBLISHED', 'PROCESSING_ERROR'].includes(row.submission.processing_status)).length
  const columns: DataColumn<StudentResultRow>[] = [
    { key: 'assignment', label: ui('Assignment'), render: row => <><strong>{row.assignment.title}</strong><span className="table-subtext">{row.assignment.language === 'cpp' ? 'C++' : 'Python'}</span></> },
    { key: 'status', label: ui('Status'), render: row => <>{row.submissionError
      ? <StatusBadge tone="danger">{ui('Status unavailable')}</StatusBadge>
      : row.submission
      ? <StatusBadge tone={submissionStatusTone(row.submission.processing_status)}>{ui(submissionStatusLabel(row.submission.processing_status))}</StatusBadge>
      : <StatusBadge tone="neutral">{ui('Not submitted')}</StatusBadge>}
      {accessToken && (row.submissionError || (row.submission && row.submission.processing_status !== 'PUBLISHED')) &&
        <ResultRefresh token={accessToken} row={row} update={next => setRows(current =>
          current.map(item => item.assignment.id === next.assignment.id ? next : item))} />}
    </> },
    { key: 'received', label: ui('Submitted'), render: row => row.submission ? formatDateTime(row.submission.submission.accepted_at) : '—' },
    { key: 'score', label: ui('Final score'), render: row => row.submissionError ? 'Unavailable'
      : row.submission?.processing_status === 'PUBLISHED' && row.submission.result ? `${formatScore(row.submission.result.final_score)} / 10` : '—' },
    { key: 'action', label: '', className: 'table-action', render: row => <button aria-pressed={selectedRow?.assignment.id === row.assignment.id} className="text-link" onClick={() => setSelectedAssignmentId(row.assignment.id)} type="button">{ui('Preview')}</button> },
  ]
  const selectedRow = rows.find(row => row.assignment.id === selectedAssignmentId)
    ?? rows.find(row => row.submission?.result) ?? rows.find(row => row.submission) ?? rows[0] ?? null

  const needsRubric = selectedRow?.submission?.processing_status === 'PUBLISHED' && selectedRow.submission.result?.criterion_scores?.length
    && !selectedRow.rubric && !selectedRow.rubricError ? selectedRow.assignment.id : null
  useEffect(() => {
    if (!accessToken || !needsRubric || loading || error || work.busy) return
    const controller = new AbortController()
    function update(change: Partial<StudentResultRow>) {
      if (!controller.signal.aborted) setRows(current => current.map(row =>
        row.assignment.id === needsRubric ? { ...row, ...change } : row))
    }
    void getAssignment(accessToken, needsRubric, controller.signal)
      .then(detail => {
        if (detail.assignment.id !== needsRubric) throw new Error('Assignment unavailable.')
        update({ rubric: detail.rubric })
      })
      .catch(() => update({ rubricError: 'Could not load rubric labels.' }))
    return () => controller.abort()
  }, [accessToken, needsRubric, loading, error, work.busy, setRows])

  if (mode !== 'api' || !accessToken) return <><PageHeader eyebrow={ui('Student workspace')} title={ui('My result')} /><FeedbackState kind="error" title={ui('Backend sign-in required')} message={ui('Sign in with a Student account using the backend API.')} /></>
  if (loading) return <><PageHeader eyebrow={ui('Student workspace')} title={ui('My result')} /><FeedbackState kind="loading" title={ui('Loading your results')} message={ui('Checking submission status for your joined assignments.')} /></>
  if (error) return <><PageHeader eyebrow={ui('Student workspace')} title={ui('My result')} /><FeedbackState kind="error" title={ui('Results could not be loaded')} message={ui(error)} action={{ label: ui('Try again'), onClick: assignmentId ? () => setRevision(n => n + 1) : work.refresh }} /></>

  if (assignmentId && selectedRow) return <>
    <PageHeader eyebrow={ui('Student workspace')} title={selectedRow.assignment.title}
      action={<Link className="button button-secondary" to="/student/results">{ui('All results')}</Link>} />
    {selectedRow.submission && selectedRow.submission.processing_status !== 'PUBLISHED' &&
      <ResultRefresh row={selectedRow} token={accessToken} update={next => setRows([next])} />}
    <SubmissionPreviewPanel assignment={selectedRow.assignment} submission={selectedRow.submission} />
    <PublishedResultPanel assignment={selectedRow.assignment} submission={selectedRow.submission} rubric={selectedRow.rubric} rubricError={selectedRow.rubricError} />
  </>

  return <>
    <PageHeader eyebrow={ui('Student workspace')} title={ui('My result')} description={ui('Submission status and published results for your assignments.')} />
    <div className="metric-grid metric-grid-three"><MetricCard label={ui('Assignments')} value={work.items.length} detail={ui('All joined assignments')} /><MetricCard label={ui('Processing')} value={work.busy ? '—' : processingCount} detail={ui('On this page')} tone="accent" /><MetricCard label={ui('Published')} value={work.busy ? '—' : publishedCount} detail={ui('On this page')} /></div>
    <Panel title={ui('My submissions and results')} description={ui('Results appear after the lecturer publishes them.')}>
      <div className="table-toolbar gradebook-filters">
        <AssignmentSearch label={ui('Search results')} value={search} onChange={setSearch} placeholder={ui('Title or language')} />
        <label className="gradebook-filter">{ui('Submission')}<select value={status} onChange={event => setStatus(event.target.value)}>
          {resultFilters.map(value => <option key={value} value={value}>{ui(value)}</option>)}
        </select></label>
        {query.sort}
        <button type="button" className="text-link" onClick={work.refresh}>{ui('Refresh')}</button>
      </div>
      {work.unavailable > 0 && <p role="status">{work.unavailable === 1 ? ui('One status is unavailable.') : work.unavailable + ' ' + ui('statuses are unavailable.')} {ui('Refresh to retry.')}</p>}
      {work.busy ? <p role="status">{ui('Checking submission statuses:')} {work.missing.length} {ui('remaining…')}</p> : <>
        <PagedResults page={page.page} pages={page.pages} setPage={query.setPage}>
          <DataTable columns={columns} emptyTitle={work.items.length ? ui('No matching results') : ui('No joined assignments')}
            emptyMessage={work.items.length ? ui('Change the search or filters.') : ui('Join an assignment to see its submission status and result here.')}
            getRowKey={row => row.assignment.id} rows={rows} />
        </PagedResults>
      </>}
    </Panel>
    {!work.busy && selectedRow && <>
    <SubmissionPreviewPanel assignment={selectedRow?.assignment ?? null} submission={selectedRow?.submission ?? null} error={selectedRow?.submissionError ?? null} />
    {selectedRow?.rubricError && <button type="button" className="text-link" onClick={() =>
      setRows(current => current.map(row => row === selectedRow ? { ...row, rubricError: null } : row))}>{ui('Retry rubric')}</button>}
    <PublishedResultPanel assignment={selectedRow?.assignment ?? null} submission={selectedRow?.submission ?? null} rubric={selectedRow?.rubric ?? null} rubricError={selectedRow?.rubricError ?? null} />
    </>}
  </>
}
