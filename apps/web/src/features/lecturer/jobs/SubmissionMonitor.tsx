import { formatDateTime } from '../../../shared/display.ts'
import { useState } from 'react'
import { Link } from 'react-router'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { MetricCard } from '../../../shared/components/MetricCard.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { RefreshStatus } from '../../../shared/components/RefreshStatus.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import type { usePolling } from '../../../shared/usePolling.ts'
import type { GradebookRow } from '../lecturer.types.ts'
import { publicationTone } from '../lecturerPresentation.ts'
import { filters, monitorRows, monitorState, type MonitorFilter } from './monitoring.ts'

type Props = {
  assignment: string
  rows: GradebookRow[]
  updated: number
  polling: ReturnType<typeof usePolling>
}

export function SubmissionMonitor({ assignment, rows, updated, polling }: Props) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<MonitorFilter>('All')
  const visible = monitorRows(rows, search, filter)
  const count = (status: MonitorFilter) => rows.filter(row => monitorState(row) === status).length
  const columns: DataColumn<GradebookRow>[] = [
    { key: 'learner', label: 'Student', render: row => <><strong>{row.learner}</strong>
      {row.mockEvidence && <StatusBadge tone="info">Mock data</StatusBadge>}</> },
    { key: 'tests', label: 'Test result', render: row => row.verdict === 'Pending' ? 'No result' : <>{row.verdict} · {row.tests}</> },
    { key: 'risk', label: 'Similarity risk', render: row => row.risk },
    { key: 'state', label: 'Submission status', render: row => <StatusBadge
      tone={monitorState(row) === 'Blocked' ? 'danger' : publicationTone(row.publication)}>{monitorState(row)}</StatusBadge> },
    { key: 'jobs', label: 'Timeline', render: row => <Link className="text-link" state={{ fromJobs: true }}
      to={'/lecturer/assignments/' + encodeURIComponent(assignment) + '/submissions/' + encodeURIComponent(row.id) + '#jobs'}>View jobs</Link> },
  ]
  return <>
    <div className="metric-grid metric-grid-four">
      <MetricCard label="Submitted" value={rows.length} detail={count('Unpublished') + ' unpublished without a blocker'} />
      <MetricCard label="Blocked" value={count('Blocked')} tone="warning" />
      <MetricCard label="Pending review" value={count('Pending review')} />
      <MetricCard label="Published" value={count('Published')} tone="accent" />
    </div>
    <Panel title="Submission monitoring" description={'Last checked ' + formatDateTime(updated, true)}
      action={<RefreshStatus {...polling} />}>
      <div className="table-toolbar gradebook-filters">
        <label className="search-field"><input type="search" aria-label="Search students" placeholder="Search student name or code"
          value={search} onChange={event => setSearch(event.target.value)} /></label>
        <label className="gradebook-filter">Status
          <select value={filter} onChange={event => setFilter(event.target.value as MonitorFilter)}>
            {filters.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
      </div>
      <DataTable rows={visible} columns={columns} getRowKey={row => row.id}
        emptyTitle={rows.length ? 'No matching submissions' : 'No submissions yet'}
        emptyMessage={rows.length ? 'Change the search or status filter.' : 'Submissions will appear here once received.'} />
      <p className="table-footer-note">Counts refer to submissions, not running jobs. Open a timeline to check individual stages.</p>
    </Panel>
  </>
}
