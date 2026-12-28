import { formatDateTime } from '../../../shared/display.ts'
import { AssignmentSearch } from '../../../shared/assignmentSearch.tsx'
import { PagedResults } from '../../../shared/components/PagedResults.tsx'
import { Link, useLocation } from 'react-router'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { MetricCard } from '../../../shared/components/MetricCard.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { useStudentWork } from '../useStudentWork.ts'
import { WorkAction } from '../WorkActions.tsx'
import { canSubmit, remaining, resultFilters } from '../studentOverview.ts'
import { submissionStatusLabel, submissionStatusTone } from '../submissions/submissionPresentation.ts'
import type { StudentAssignmentSummary } from './assignment.types.ts'
import { assignmentTone } from './assignmentPresentation.ts'

export function AssignmentListPage() {
  const work = useStudentWork('assignments')
  const location = useLocation()
  const { items, now, checked, page, query } = work
  const { search, setSearch, status, setStatus, language, setLanguage } = query
  const columns: DataColumn<StudentAssignmentSummary>[] = [
    { key: 'assignment', label: 'Assignment', render: item => <><Link className="text-link" state={{ listSearch: location.search, listKey: location.key }} to={'/student/assignments/' + encodeURIComponent(item.id)}>{item.title}</Link>
      <span className="table-subtext">{item.language === 'cpp' ? 'C++' : 'Python'}</span></> },
    { key: 'due', label: 'Due date', render: item => <>{item.deadline_at ? formatDateTime(item.deadline_at) : 'No deadline'}
      {item.deadline_at && item.status === 'OPEN' && <span className="table-subtext">{remaining(item.deadline_at, now)}</span>}</> },
    { key: 'status', label: 'Assignment status', render: item => <StatusBadge tone={assignmentTone(item.status)}>{item.status[0] + item.status.slice(1).toLowerCase()}</StatusBadge> },
    { key: 'submission', label: 'Submission', render: item => {
      const row = checked.get(item.id)
      if (!row) return 'Not checked'
      if (row.submissionError) return <StatusBadge tone="danger">Unavailable</StatusBadge>
      return row.submission ? <StatusBadge tone={submissionStatusTone(row.submission.processing_status)}>{submissionStatusLabel(row.submission.processing_status)}</StatusBadge> : 'Not submitted'
    } },
    { key: 'action', label: 'Action', className: 'table-action', render: item => {
      const row = checked.get(item.id)
      return row ? <WorkAction row={row} work={work} /> : <button type="button" className="text-link" disabled={work.busy} onClick={() => work.retry(item)}>Check status</button>
    } },
  ]
  return <>
    <PageHeader eyebrow="Student workspace" title="My assignments" action={<Link className="button button-primary" to="/student/join">Join assignment</Link>} />
    {!work.token ? <FeedbackState kind="error" title="Backend sign-in required" message="Sign in with a Student account to see your assignments." />
      : work.loading ? <FeedbackState kind="loading" title="Loading assignments" message="Fetching your assignments." />
      : work.error ? <FeedbackState kind="error" title="Assignments could not be loaded" message={work.error} action={{ label: 'Try again', onClick: work.refresh }} />
      : <>
        <div className="metric-grid metric-grid-three">
          <MetricCard label="Assignments" value={items.length} detail="In your workspace" />
          <MetricCard label="Open" value={items.filter(item => canSubmit(item, now)).length} detail="Within the submission window" tone="accent" />
          <MetricCard label="Completed" value={items.filter(item => item.status === 'COMPLETED').length} detail="Finished assessments" />
        </div>
        <Panel title="Assignment list" className="assignment-panel">

          <div className="table-toolbar gradebook-filters">
            <AssignmentSearch value={search} onChange={setSearch} placeholder="Title or language" />
            <label className="gradebook-filter">Submission<select value={status} onChange={event => setStatus(event.target.value)}>
              {resultFilters.map(value => <option key={value}>{value}</option>)}
            </select></label>
            <label className="gradebook-filter">Language<select value={language} onChange={event => setLanguage(event.target.value)}>
              <option>All</option><option value="cpp">C++</option><option value="python">Python</option>
            </select></label>
            {query.sort}
            <button className="text-link" type="button" onClick={work.refresh}>Refresh</button>
          </div>
          <p role="status">{work.busy ? 'Checking submission status…' : page.range}</p>
          {work.unavailable > 0 && <p role="status">{work.unavailable === 1 ? 'One status is unavailable.' : work.unavailable + ' statuses are unavailable.'} Refresh to retry.</p>}
          {(!work.busy || status === 'All') && <PagedResults page={page.page} pages={page.pages} setPage={query.setPage}>
            <DataTable columns={columns} rows={page.items} getRowKey={item => item.id}
              emptyTitle={items.length ? 'No matching assignments' : 'No assignments yet'}
              emptyMessage={items.length ? 'Change the search or filters.' : 'Join an assignment with the code from your lecturer.'} />
          </PagedResults>}
        </Panel>
      </>}
  </>
}
