import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { MetricCard } from '../../../shared/components/MetricCard.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import type { GradebookRow } from '../lecturer.types.ts'
import { publicationTone } from '../lecturerPresentation.ts'
import { getMockGradebook } from './gradebook.mock.api.ts'

type RiskFilter = 'ALL' | GradebookRow['risk']

export function GradebookPage() {
  const [rows, setRows] = useState<GradebookRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('ALL')
  const [publicationFilter, setPublicationFilter] = useState<'ALL' | GradebookRow['publication']>('ALL')

  const loadRows = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setRows(await getMockGradebook())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load mock gradebook data.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadRows()
  }, [loadRows])

  const filteredRows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return rows.filter(row => (riskFilter === 'ALL' || row.risk === riskFilter)
      && (publicationFilter === 'ALL' || row.publication === publicationFilter)
      && (!query || `${row.learner} ${row.assignmentTitle}`.toLocaleLowerCase().includes(query)))
  }, [publicationFilter, riskFilter, rows, search])

  const columns: DataColumn<GradebookRow>[] = [
    { key: 'assignment', label: 'Assignment', render: row => <><strong>{row.assignmentTitle}</strong><span className="table-subtext">{row.learner}</span></> },
    { key: 'verdict', label: 'Test result', render: row => <><span className={`verdict verdict-${row.verdict.toLowerCase().replace(' ', '-')}`}>{row.verdict}</span><span className="table-subtext">{row.tests} cases</span></> },
    { key: 'risk', label: 'Similarity signal', render: row => <StatusBadge tone={riskTone(row.risk)}>{row.risk === 'None' ? 'No signal' : row.risk}</StatusBadge> },
    { key: 'ai-score', label: 'AI score', render: row => row.aiScore ? `${row.aiScore} / 10` : '—' },
    { key: 'final-score', label: 'Final score', render: row => row.finalScore ? <strong>{row.finalScore} / 10</strong> : '—' },
    { key: 'publication', label: 'Publication', render: row => <StatusBadge tone={publicationTone(row.publication)}>{row.publication}</StatusBadge> },
    { key: 'action', label: '', className: 'table-action', render: row => <Link className="text-link" to={`/lecturer/submissions/${row.id}`}>Review</Link> },
  ]

  if (loading) return <><PageHeader eyebrow="Assessment · Mock data" title="Gradebook" /><FeedbackState kind="loading" title="Loading mock gradebook" message="Preparing synthetic rows for this Lecturer preview." /></>
  if (error) return <><PageHeader eyebrow="Assessment · Mock data" title="Gradebook" /><FeedbackState kind="error" title="Gradebook unavailable" message={error} action={{ label: 'Try again', onClick: () => void loadRows() }} /></>

  const publishedCount = rows.filter(row => row.publication === 'Published').length
  const reviewCount = rows.filter(row => row.publication === 'Pending review').length
  const riskCount = rows.filter(row => row.risk === 'High').length
  return <>
    <PageHeader eyebrow="Assessment · Mock data" title="Gradebook" description="Synthetic Lecturer-only assessment rows. Similarity is a review signal, not a misconduct finding." />
    <div className="metric-grid metric-grid-four"><MetricCard label="Submissions" value={rows.length} detail="Synthetic preview rows" /><MetricCard label="Published" value={publishedCount} tone="accent" /><MetricCard label="Pending review" value={reviewCount} tone="warning" /><MetricCard label="High similarity" value={riskCount} tone="warning" /></div>
    <Panel title="Assessment results" description="Mock data · review and publication changes stay in this browser session and are not sent to the backend.">
      <div className="table-toolbar gradebook-filters">
        <label className="search-field"><span aria-hidden="true">⌕</span><span className="sr-only">Search gradebook</span><input onChange={event => setSearch(event.target.value)} placeholder="Search student or assignment" value={search} /></label>
        <label className="gradebook-filter"><span>Similarity</span><select onChange={event => setRiskFilter(event.target.value as RiskFilter)} value={riskFilter}><option value="ALL">All</option><option value="High">High</option><option value="Medium">Medium</option><option value="Low">Low</option><option value="None">No signal</option></select></label>
        <label className="gradebook-filter"><span>Publication</span><select onChange={event => setPublicationFilter(event.target.value as 'ALL' | GradebookRow['publication'])} value={publicationFilter}><option value="ALL">All</option><option value="Pending review">Pending review</option><option value="Published">Published</option><option value="Unpublished">Unpublished</option></select></label>
      </div>
      <DataTable columns={columns} emptyTitle={rows.length ? 'No matching submissions' : 'No mock submissions'} emptyMessage={rows.length ? 'Change the search or filters to see other synthetic rows.' : 'No synthetic submission rows are configured.'} getRowKey={row => row.id} rows={filteredRows} />
      <p className="table-footer-note">Rows are synthetic previews. Pending and unpublished scores are shown only in this Lecturer interface.</p>
    </Panel>
  </>
}

function riskTone(risk: GradebookRow['risk']): 'danger' | 'pending' | 'info' | 'neutral' {
  if (risk === 'High') return 'danger'
  if (risk === 'Medium') return 'pending'
  if (risk === 'Low') return 'info'
  return 'neutral'
}
