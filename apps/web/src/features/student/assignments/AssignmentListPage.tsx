import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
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
  const { ui } = useLanguage()
  const work = useStudentWork('assignments')
  const location = useLocation()
  const { items, now, checked, page, query } = work
  const { search, setSearch, status, setStatus, language, setLanguage } = query
  const columns: DataColumn<StudentAssignmentSummary>[] = [
    { key: 'assignment', label: ui('Assignment'), render: item => <><Link className="text-link" state={{ listSearch: location.search, listKey: location.key }} to={'/student/assignments/' + encodeURIComponent(item.id)}>{item.title}</Link>
      <span className="table-subtext">{item.language === 'cpp' ? 'C++' : 'Python'}</span></> },
    { key: 'due', label: ui('Due date'), render: item => <>{item.deadline_at ? formatDateTime(item.deadline_at) : ui('No deadline')}
      {item.deadline_at && item.status === 'OPEN' && <span className="table-subtext">{ui(remaining(item.deadline_at, now))}</span>}</> },
    { key: 'status', label: ui('Assignment status'), render: item => <StatusBadge tone={assignmentTone(item.status)}>{ui(item.status[0] + item.status.slice(1).toLowerCase())}</StatusBadge> },
    { key: 'submission', label: ui('Submission'), render: item => {
      const row = checked.get(item.id)
      if (!row) return 'Not checked'
      if (row.submissionError) return <StatusBadge tone="danger">{ui('Unavailable')}</StatusBadge>
      return row.submission ? <StatusBadge tone={submissionStatusTone(row.submission.processing_status)}>{ui(submissionStatusLabel(row.submission.processing_status))}</StatusBadge> : 'Not submitted'
    } },
    { key: 'action', label: ui('Action'), className: 'table-action', render: item => {
      const row = checked.get(item.id)
      return row ? <WorkAction row={row} work={work} /> : <button type="button" className="text-link" disabled={work.busy} onClick={() => work.retry(item)}>{ui('Check status')}</button>
    } },
  ]
  return <>
    <PageHeader eyebrow={ui('Student workspace')} title={ui('My assignments')} action={<Link className="button button-primary" to="/student/join">{ui('Join assignment')}</Link>} />
    {!work.token ? <FeedbackState kind="error" title={ui('Backend sign-in required')} message={ui('Sign in with a Student account to see your assignments.')} />
      : work.loading ? <FeedbackState kind="loading" title={ui('Loading assignments')} message={ui('Fetching your assignments.')} />
      : work.error ? <FeedbackState kind="error" title={ui('Assignments could not be loaded')} message={ui(work.error)} action={{ label: ui('Try again'), onClick: work.refresh }} />
      : <>
        <div className="metric-grid metric-grid-three">
          <MetricCard label={ui('Assignments')} value={items.length} detail={ui('In your workspace')} />
          <MetricCard label={ui('Open')} value={items.filter(item => canSubmit(item, now)).length} detail={ui('Within the submission window')} tone="accent" />
          <MetricCard label={ui('Completed')} value={items.filter(item => item.status === 'COMPLETED').length} detail={ui('Finished assessments')} />
        </div>
        <Panel title={ui('Assignment list')} className="assignment-panel">

          <div className="table-toolbar gradebook-filters">
            <AssignmentSearch value={search} onChange={setSearch} placeholder={ui('Title or language')} />
            <label className="gradebook-filter">{ui('Submission')}<select value={status} onChange={event => setStatus(event.target.value)}>
              {resultFilters.map(value => <option key={value} value={value}>{ui(value)}</option>)}
            </select></label>
            <label className="gradebook-filter">{ui('Language')}<select value={language} onChange={event => setLanguage(event.target.value)}>
              <option value="All">{ui('All')}</option><option value="cpp">C++</option><option value="python">Python</option>
            </select></label>
            {query.sort}
            <button className="text-link" type="button" onClick={work.refresh}>{ui('Refresh')}</button>
          </div>
          <p role="status">{work.busy ? ui('Checking submission status…') : page.range}</p>
          {work.unavailable > 0 && <p role="status">{work.unavailable === 1 ? ui('One status is unavailable.') : work.unavailable + ' ' + ui('statuses are unavailable.')} {ui('Refresh to retry.')}</p>}
          {(!work.busy || status === 'All') && <PagedResults page={page.page} pages={page.pages} setPage={query.setPage}>
            <DataTable columns={columns} rows={page.items} getRowKey={item => item.id}
              emptyTitle={items.length ? ui('No matching assignments') : ui('No assignments yet')}
              emptyMessage={items.length ? ui('Change the search or filters.') : ui('Join an assignment with the code from your lecturer.')} />
          </PagedResults>}
        </Panel>
      </>}
  </>
}
