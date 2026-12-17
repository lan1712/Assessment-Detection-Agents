import { Link, useLocation } from 'react-router'
import type { StudentResultRow } from './results/studentResultsPresentation.ts'
import { actionFor } from './studentOverview.ts'
import type { useStudentWork } from './useStudentWork.ts'

type Work = ReturnType<typeof useStudentWork>

export function WorkAction({ row, work }: { row: StudentResultRow; work: Work }) {
  const location = useLocation()
  const action = actionFor(row, work.now)
  const id = encodeURIComponent(row.assignment.id)
  if (action === 'Retry') return <button type="button" className="text-link" disabled={work.busy} onClick={() => work.retry(row.assignment)}>Retry</button>
  const path = action === 'Submit' || action === 'View submission' ? '/student/submit/' + id
    : '/student/assignments/' + id + (action === 'View assignment' ? '' : '/result')
  return <Link className="text-link" to={path} state={{ listSearch: location.search }}>{action}</Link>
}

export function WorkCoverage({ work }: { work: Work }) {
  const missing = work.rows.filter(row => row.submissionError).length
  return <div className="student-coverage">
    <span role="status">{work.busy ? 'Checking submission status…' :
      'Status confirmed for ' + (work.rows.length - missing) + ' of ' + work.items.length + ' assignments.'}
      {missing > 0 && ' Unavailable: ' + missing + '.'}</span>
    {!work.busy && work.rows.length < work.items.length &&
      <button type="button" className="text-link" onClick={work.more}>Check more assignments</button>}
    <button type="button" className="text-link" disabled={work.busy} onClick={work.refresh}>Refresh</button>
  </div>
}
