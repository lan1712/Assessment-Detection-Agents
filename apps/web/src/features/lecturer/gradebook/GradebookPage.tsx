import { Link } from 'react-router'
import { gradebookRows } from '../../../mocks/fixtures/assessments.ts'
import type { GradebookRow } from '../lecturer.types.ts'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { MetricCard } from '../../../shared/components/MetricCard.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { publicationTone } from '../lecturerPresentation.ts'

export function GradebookPage() {
  const columns: DataColumn<GradebookRow>[] = [
    { key: 'learner', label: 'Learner', render: (row) => <strong>{row.learner}</strong> },
    { key: 'verdict', label: 'Verdict', render: (row) => <span className={`verdict verdict-${row.verdict.toLowerCase().replace(' ', '-')}`}>{row.verdict}</span> },
    { key: 'tests', label: 'Tests', render: (row) => row.tests },
    { key: 'risk', label: 'Similarity review', render: (row) => row.risk === '—' ? '—' : <StatusBadge tone={row.risk === 'High' ? 'danger' : row.risk === 'Medium' ? 'pending' : 'neutral'}>{row.risk}</StatusBadge> },
    { key: 'ai-score', label: 'Assessment score', render: (row) => row.aiScore },
    { key: 'final', label: 'Final score', render: (row) => <strong>{row.finalScore}</strong> },
    { key: 'publication', label: 'Publication', render: (row) => <StatusBadge tone={publicationTone(row.publication)}>{row.publication}</StatusBadge> },
    { key: 'action', label: '', className: 'table-action', render: () => <Link className="text-link" to="/lecturer/submissions/demo-01">Review</Link> },
  ]
  return <><PageHeader eyebrow="Assessment · synthetic demo" title="Gradebook" description="Review submission status and publication state for this assignment." action={<StatusBadge tone="info">Algorithm warm-up</StatusBadge>} /><div className="metric-grid metric-grid-four"><MetricCard label="Accepted submissions" value={3} /><MetricCard label="Published" value={2} tone="accent" /><MetricCard label="Pending review" value={1} tone="warning" /><MetricCard label="Unpublished" value={1} /></div><Panel title="Assessment results" description="Lecturer-only synthetic rows. Similarity is a review signal, not a misconduct finding."><div className="table-toolbar"><label className="search-field"><span aria-hidden="true">⌕</span><span className="sr-only">Search gradebook</span><input placeholder="Search learner" /></label><button className="button button-secondary button-small" type="button">Filter risk</button></div><DataTable columns={columns} getRowKey={(row) => row.id} rows={gradebookRows} /><p className="table-footer-note">Pending and unpublished scores appear only in this Lecturer view.</p></Panel></>
}
