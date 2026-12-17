import { useEffect, useMemo, useState } from 'react'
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
import { getMockGradebook } from './gradebook.mock.api.ts'

import { useAuth } from '../../auth/useAuth.ts'
import { gradebook, gradebookAssignments } from './gradebook.api.ts'
import type { AssignmentSummary } from '../assignments/assignment.types.ts'

type RiskFilter = 'ALL' | GradebookRow['risk']

export function GradebookPage({ jobs = false }: { jobs?: boolean }) {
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

  if (mode === 'mock') return <Results />
  if (!assignments && !error) return <FeedbackState kind="loading" title="Loading assignments" message="Preparing your workspace." />
  const selected = assignments?.find(item => item.id === assignmentId)
  return (
    <>
      <PageHeader eyebrow="Lecturer workspace" title={jobs ? 'Job monitoring' : 'Gradebook'}
        description={jobs ? 'Select an assignment and open a submission to inspect its jobs.' : 'Select an assignment to review its submissions.'} />
      <Panel title="Assignment">
        <label className="field">Assignment title
          <select value={selected?.id ?? ''} onChange={e => setParams({ assignment: e.target.value })}>
            <option value="">Choose an assignment</option>
            {assignments?.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        {assignments?.length === 0 && <FeedbackState kind="empty" title="No assignments" message="Open an assignment first." />}
        {error && <FeedbackState kind="error" title="Assignments unavailable" message={error}
          action={{ label: 'Retry', onClick: () => setRetry(n => n + 1) }} />}
      </Panel>
      {selected && accessToken && <Results jobs={jobs} key={selected.id} assignment={selected} token={accessToken} />}
    </>
  )
}

function Results({ assignment, token, jobs }: { assignment?: AssignmentSummary; token?: string; jobs?: boolean }) {
  const [rows, setRows] = useState<GradebookRow[]>([])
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
      if (active) setRows(items)
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : 'Gradebook unavailable.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false; controller.abort() }
  }, [assignment, token, retry])

  const polling = usePolling(token, loading || error ? undefined : assignment?.id,
    assignment ? gradebookDelay(assignment.status, rows) : null,
    signal => gradebook(token!, assignment!.id, assignment!.title, signal), setRows)

  const filteredRows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return rows.filter(row => (riskFilter === 'ALL' || row.risk === riskFilter)
      && (publicationFilter === 'ALL' || row.publication === publicationFilter)
      && (!query || `${row.learner} ${row.assignmentTitle}`.toLocaleLowerCase().includes(query)))
  }, [publicationFilter, riskFilter, rows, search])

  const columns: DataColumn<GradebookRow>[] = [
    { key: 'assignment', label: 'Assignment', render: row => <><strong>{row.assignmentTitle}</strong>{row.mockEvidence && <StatusBadge tone="info">Mock data</StatusBadge>}<span className="table-subtext">{row.learner}</span></> },
    { key: 'verdict', label: 'Test result', render: row => <><span className={`verdict verdict-${row.verdict.toLowerCase().replace(' ', '-')}`}>{row.verdict}</span><span className="table-subtext">{row.tests} cases</span></> },
    { key: 'risk', label: 'Similarity signal', render: row => <StatusBadge tone={riskTone(row.risk)}>{row.risk}</StatusBadge> },
    { key: 'ai-score', label: 'AI score', render: row => row.aiScore ? `${row.aiScore} / 10` : '—' },
    { key: 'final-score', label: 'Final score', render: row => row.finalScore ? <strong>{row.finalScore} / 10</strong> : '—' },
    { key: 'publication', label: 'Publication', render: row => <StatusBadge tone={publicationTone(row.publication)}>{row.publication}</StatusBadge> },
    { key: 'action', label: '', className: 'table-action', render: row => <Link className="text-link" to={assignment ? '/lecturer/assignments/' + assignment.id + '/submissions/' + row.id + (jobs ? '#jobs' : '') : '/lecturer/submissions/' + row.id}>{jobs ? 'View jobs' : 'Review'}</Link> },
  ]

  if (loading) return <FeedbackState kind="loading" title="Loading gradebook" message="Fetching submissions." />
  if (error) return <FeedbackState kind="error" title="Gradebook unavailable" message={error}
    action={{ label: 'Try again', onClick: () => setRetry(n => n + 1) }} />

  const publishedCount = rows.filter(row => row.publication === 'Published').length
  const reviewCount = rows.filter(row => row.publication === 'Pending review').length
  const riskCount = rows.filter(row => row.risk === 'High').length
  return <>
    {!assignment && <PageHeader eyebrow="Mock data" title="Gradebook" description="Synthetic review preview. Changes remain local." />}
    <div className="metric-grid metric-grid-four"><MetricCard label="Submissions" value={rows.length} detail={assignment?.title ?? "Mock data"} /><MetricCard label="Published" value={publishedCount} tone="accent" /><MetricCard label="Pending review" value={reviewCount} tone="warning" /><MetricCard label="High similarity" value={riskCount} tone="warning" /></div>
    <Panel title="Assessment results" description="Similarity is a signal for human review."
      action={assignment && <RefreshStatus {...polling} />}>
      <div className="table-toolbar gradebook-filters">
        <label className="search-field"><span aria-hidden="true">⌕</span><span className="sr-only">Search gradebook</span><input onChange={event => setSearch(event.target.value)} placeholder="Search student or assignment" value={search} /></label>
        <label className="gradebook-filter"><span>Similarity</span><select onChange={event => setRiskFilter(event.target.value as RiskFilter)} value={riskFilter}><option value="ALL">All</option><option value="High">High</option><option value="Medium">Medium</option><option value="Low">Low</option><option>No result</option><option>Scan failed</option><option>Unknown</option></select></label>
        <label className="gradebook-filter"><span>Publication</span><select onChange={event => setPublicationFilter(event.target.value as 'ALL' | GradebookRow['publication'])} value={publicationFilter}><option value="ALL">All</option><option value="Pending review">Pending review</option><option value="Published">Published</option><option value="Unpublished">Unpublished</option></select></label>
      </div>
      <DataTable columns={columns} emptyTitle={rows.length ? 'No matching submissions' : 'No submissions'} emptyMessage={rows.length ? 'Change the search or filters to see other rows.' : 'No submissions yet.'} getRowKey={row => row.id} rows={filteredRows} />
      <p className="table-footer-note">Pending and unpublished scores are shown only in this Lecturer interface.</p>
    </Panel>
  </>
}

function riskTone(risk: GradebookRow['risk']): 'danger' | 'pending' | 'info' | 'neutral' {
  if (risk === 'High' || risk === 'Scan failed') return 'danger'
  if (risk === 'Medium') return 'pending'
  if (risk === 'Low') return 'info'
  return 'neutral'
}
