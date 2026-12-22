import { formatScore } from '../../../shared/display.ts'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { MetricCard } from '../../../shared/components/MetricCard.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import type { GradebookRow } from '../lecturer.types.ts'
import { gradebookDelay, publicationTone } from '../lecturerPresentation.ts'
import { usePolling } from '../../../shared/usePolling.ts'
import { RefreshStatus } from '../../../shared/components/RefreshStatus.tsx'
import { similarityFixtures } from '../../../mocks/fixtures/submissionReviews.ts'
import { getMockGradebook } from './gradebook.mock.api.ts'
import { filterSubmissions, riskCounts } from './submissionFilters.ts'
import { AssignmentBrowser } from './AssignmentBrowser.tsx'
import { SubmissionMonitor } from '../jobs/SubmissionMonitor.tsx'

import { useAuth } from '../../auth/useAuth.ts'
import { gradebook, gradebookAssignments } from './gradebook.api.ts'
import type { AssignmentSummary } from '../assignments/assignment.types.ts'

const LecturerGradebook = lazy(() => import('../../../mocks/LecturerGradebook.tsx'))

type RiskFilter = 'ALL' | GradebookRow['risk']

const evidenceTitle = 'Similarity & Viva'
const evidenceDescription = 'Inspect matched code and prepare oral defense questions for each submission.'

export function GradebookPage({ jobs = false, evidence = false }: { jobs?: boolean; evidence?: boolean }) {
  const { mode, accessToken } = useAuth()
  const [params, setParams] = useSearchParams()
  const assignmentId = params.get('assignment')
  const [assignments, setAssignments] = useState<AssignmentSummary[] | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (mode !== 'api' || !accessToken) return
    let active = true
    setError('')
    void gradebookAssignments(accessToken).then(items => {
      if (active) setAssignments(items)
    }).catch(() => {
      if (active) setError('Could not load assignment choices.')
    })
    return () => { active = false }
  }, [accessToken, mode, retry])

  if (mode === 'mock') {
    if (evidence) return <Results evidence />
    if (params.get('view') === 'review') return <>
      <Link className="text-link" to="/lecturer/gradebook">Back to my gradebook</Link>
      <Results evidence={false} />
    </>
    return <Suspense fallback={<p role="status">Loading gradebook...</p>}><LecturerGradebook /></Suspense>
  }
  if (!assignments && !error) return <FeedbackState kind="loading" title="Loading assignments" message="Preparing your workspace." />
  const selected = assignments?.find(item => item.id === assignmentId)
  return (
    <>
      <PageHeader eyebrow="Lecturer workspace" title={evidence ? evidenceTitle : jobs ? 'Job monitoring' : 'Gradebook'}
        description={evidence ? evidenceDescription : jobs ? 'Select an assignment and open a submission to inspect its jobs.' : 'Select an assignment to review its submissions.'} />
      {error ? <FeedbackState kind="error" title="Assignments unavailable" message={error}
        action={{ label: 'Retry', onClick: () => setRetry(n => n + 1) }} /> :
      <AssignmentBrowser items={assignments ?? []} selected={selected}
        onSelect={id => setParams(id ? { assignment: id } : {})} />}
      {selected && accessToken && <Results jobs={jobs} evidence={evidence} key={selected.id} assignment={selected} token={accessToken} />}
    </>
  )
}

function Results({ assignment, token, jobs, evidence }: { assignment?: AssignmentSummary; token?: string; jobs?: boolean; evidence: boolean }) {
  const [allRows, setRows] = useState<GradebookRow[]>([])
  const [updated, setUpdated] = useState(0)
  function acceptRows(items: GradebookRow[]) {
    setRows(items)
    setUpdated(Date.now())
  }
  const [mockTitle, setMockTitle] = useState('')
  const rows = useMemo(() => mockTitle ? allRows.filter(row => row.assignmentTitle === mockTitle) : allRows, [allRows, mockTitle])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('ALL')
  const [publicationFilter, setPublicationFilter] = useState<'ALL' | GradebookRow['publication']>('ALL')

  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    const controller = new AbortController()
    const request = assignment ? gradebook(token!, assignment.id, assignment.title, controller.signal) : getMockGradebook()
    void request.then(items => {
      if (active) acceptRows(items)
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : 'Gradebook unavailable.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false; controller.abort() }
  }, [assignment, token, retry])

  const polling = usePolling(token, loading || error ? undefined : assignment?.id,
    assignment ? gradebookDelay(assignment.status, rows) : null,
    signal => gradebook(token!, assignment!.id, assignment!.title, signal), acceptRows)

  const filteredRows = useMemo(() => filterSubmissions(rows, search, riskFilter, publicationFilter),
    [publicationFilter, riskFilter, rows, search])

  function reviewPath(row: GradebookRow) {
    const base = assignment ? '/lecturer/assignments/' + encodeURIComponent(assignment.id) : '/lecturer'
    return base + '/submissions/' + encodeURIComponent(row.id)
  }

  const evidenceColumns: DataColumn<GradebookRow>[] = [
    { key: 'student', label: 'Student', render: row => <><strong>{row.learner}</strong>
      {row.mockEvidence && <StatusBadge tone="info">Mock data</StatusBadge>}
      {!assignment && <span className="table-subtext">{row.assignmentTitle}</span>}</> },
    { key: 'risk', label: 'Similarity risk', render: row => {
      const report = !assignment && similarityFixtures[row.id]
      return <><StatusBadge tone={riskTone(row.risk)}>{row.risk}</StatusBadge>
        {report && report.similarity_percent !== null && report.compared_with &&
          <span className="table-subtext">{report.similarity_percent}% vs {report.compared_with}</span>}
      </>
    } },
    { key: 'publication', label: 'Publication', render: row => <StatusBadge tone={publicationTone(row.publication)}>{row.publication}</StatusBadge> },
    { key: 'evidence', label: 'Review', render: row => <div className="evidence-links">
      <Link className="text-link" state={{ fromEvidence: true }} to={reviewPath(row) + '#similarity'}>Similarity</Link>
      <Link className="text-link" state={{ fromEvidence: true }} to={reviewPath(row) + '#viva'}>Viva</Link>
    </div> },
  ]

  const columns: DataColumn<GradebookRow>[] = [
    { key: 'assignment', label: 'Assignment', render: row => <><strong>{row.assignmentTitle}</strong>{row.mockEvidence && <StatusBadge tone="info">Mock data</StatusBadge>}<span className="table-subtext">{row.learner}</span></> },
    { key: 'verdict', label: 'Test result', render: row => <><span className={`verdict verdict-${row.verdict.toLowerCase().replace(' ', '-')}`}>{row.verdict}</span><span className="table-subtext">{row.tests} cases</span></> },
    { key: 'risk', label: 'Similarity signal', render: row => <StatusBadge tone={riskTone(row.risk)}>{row.risk}</StatusBadge> },
    { key: 'ai-score', label: 'AI score', render: row => row.aiScore ? `${formatScore(row.aiScore)} / 10` : '—' },
    { key: 'final-score', label: 'Final score', render: row => row.finalScore ? <strong>{formatScore(row.finalScore)} / 10</strong> : '—' },
    { key: 'publication', label: 'Publication', render: row => <StatusBadge tone={publicationTone(row.publication)}>{row.publication}</StatusBadge> },
    { key: 'action', label: '', className: 'table-action', render: row => <Link className="text-link" to={reviewPath(row)}>Review</Link> },
  ]

  if (loading) return <FeedbackState kind="loading" title="Loading submissions" message="Fetching assessment results." />
  if (error) return <FeedbackState kind="error" title="Submissions unavailable" message={error}
    action={{ label: 'Try again', onClick: () => setRetry(n => n + 1) }} />

  if (jobs && assignment) return <SubmissionMonitor assignment={assignment.id} rows={rows} updated={updated} polling={polling} />
  const publishedCount = rows.filter(row => row.publication === 'Published').length
  const reviewCount = rows.filter(row => row.publication === 'Pending review').length
  const counts = riskCounts(rows)
  const mockItems = assignment ? [] : [...new Set(allRows.map(row => row.assignmentTitle))].map(title => ({ id: title, title }))
  return <>
    {!assignment && <PageHeader eyebrow="Mock data" title={evidence ? evidenceTitle : 'Gradebook'} description="Synthetic review preview. Changes remain local." />}
    {!assignment && <AssignmentBrowser items={mockItems} selected={mockItems.find(item => item.id === mockTitle)}
      onSelect={title => { setMockTitle(title); setSearch(''); setRiskFilter('ALL'); setPublicationFilter('ALL') }} />}
    {(assignment || mockTitle) && <>
    <div className="metric-grid metric-grid-four">
      <MetricCard label="Submissions" value={rows.length} detail={evidence ? counts.other + ' without a risk level' : assignment?.title ?? 'Mock data'} />
      {evidence ? <>
        <MetricCard label="High risk" value={counts.High} tone="warning" />
        <MetricCard label="Medium risk" value={counts.Medium} />
        <MetricCard label="Low risk" value={counts.Low} tone="accent" />
      </> : <>
        <MetricCard label="Published" value={publishedCount} tone="accent" />
        <MetricCard label="Pending review" value={reviewCount} tone="warning" />
        <MetricCard label="High similarity" value={counts.High} tone="warning" />
      </>}
    </div>
    <Panel title={evidence ? 'Submission evidence' : 'Assessment results'} description="Similarity is a signal for human review."
      action={assignment && <RefreshStatus {...polling} />}>
      <div className="table-toolbar gradebook-filters">
        <label className="search-field"><span aria-hidden="true">⌕</span><span className="sr-only">{evidence ? 'Search submission evidence' : 'Search gradebook'}</span><input onChange={event => setSearch(event.target.value)} placeholder="Search student or assignment" value={search} /></label>
        <label className="gradebook-filter"><span>Similarity</span><select onChange={event => setRiskFilter(event.target.value as RiskFilter)} value={riskFilter}><option value="ALL">All</option><option value="High">High</option><option value="Medium">Medium</option><option value="Low">Low</option><option>No result</option><option>Scan failed</option><option>Unknown</option></select></label>
        <label className="gradebook-filter"><span>Publication</span><select onChange={event => setPublicationFilter(event.target.value as 'ALL' | GradebookRow['publication'])} value={publicationFilter}><option value="ALL">All</option><option value="Pending review">Pending review</option><option value="Published">Published</option><option value="Unpublished">Unpublished</option></select></label>
      </div>
      <DataTable columns={evidence ? evidenceColumns : columns} emptyTitle={rows.length ? 'No matching submissions' : 'No submissions'} emptyMessage={rows.length ? 'Change the search or filters to see other rows.' : 'No submissions yet.'} getRowKey={row => row.id} rows={filteredRows} />
      <p className="table-footer-note">{evidence ? 'No result means the scan status is not yet confirmed. Open Similarity to check processing details.' : 'Pending and unpublished scores are shown only in this Lecturer interface.'}</p>
    </Panel>
    </>}
  </>
}

function riskTone(risk: GradebookRow['risk']): 'danger' | 'pending' | 'info' | 'neutral' {
  if (risk === 'High' || risk === 'Scan failed') return 'danger'
  if (risk === 'Medium') return 'pending'
  if (risk === 'Low') return 'info'
  return 'neutral'
}
