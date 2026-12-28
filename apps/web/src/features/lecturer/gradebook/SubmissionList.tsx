import { useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router'
import type { GradebookRow } from '../../../shared/api/v2/types.ts'
import { AssignmentSearch, pageOf } from '../../../shared/assignmentSearch.tsx'
import { DataTable } from '../../../shared/components/DataTable.tsx'
import { PagedResults } from '../../../shared/components/PagedResults.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { usePhoneLayout } from '../../../shared/usePhoneLayout.ts'
import { publicationLabel, statusLabel } from './grading.ts'
import './submission-list.css'

export type SubmissionFilter = {
  code: string
  status: string
  offset: number
  review?: { id: string; index: number }
}
export const initialFilter: SubmissionFilter = { code: '', status: '', offset: 0 }

type Props = {
  rows: GradebookRow[]
  base: string
  filter: SubmissionFilter
  setFilter: (next: SubmissionFilter) => void
}

export function SubmissionList({ rows, base, filter, setFilter }: Props) {
  const size = usePhoneLayout() ? 10 : 20
  const container = useRef<HTMLDivElement>(null)
  const { code, status, offset, review } = filter
  const term = code.trim().toLowerCase()
  const statuses = new Set(rows.map(r => r.status))
  const matches = rows.filter(r => (!status || r.status === status) && r.student_code.toLowerCase().includes(term))
  // Keep the same student in view after resizing, or when polling changes the order.
  const index = review ? matches.findIndex(r => r.submission_id === review.id) : -1
  const position = index >= 0 ? index : review?.index ?? offset
  const result = pageOf(matches, Math.floor(position / size) + 1, size)
  const start = (result.page - 1) * size

  useLayoutEffect(() => {
    if (review) {
      const links = container.current?.querySelectorAll<HTMLAnchorElement>('tbody a')
      const target = links?.[Math.min(position - start, links.length - 1)] ??
        container.current?.querySelector<HTMLInputElement>('input[type=search]')
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'center' })
    }
    if (review || offset !== start) setFilter({ code, status, offset: start })
  }, [review, code, status, offset, start, position, setFilter])

  return <div ref={container} className="submission-list">
    <Panel title={'Submissions (' + rows.length + ')'} description="Risk, proposed scores and similarity percentages are simulated.">
      <div className="submission-tools">
        <AssignmentSearch label="Student code" placeholder="Search by student code" value={code}
          onChange={value => setFilter({ code: value, status, offset: 0 })} />
        <select className="submission-status" aria-label="Submission status" value={status}
          onChange={e => setFilter({ code, status: e.target.value, offset: 0 })}>
          <option value="">All statuses</option>
          {Object.entries(statusLabel).map(([key, label]) => (key === status || statuses.has(key as GradebookRow['status'])) &&
            <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      {(term || status) && <div className="submission-count">
        <span role="status">{matches.length} of {rows.length} submissions</span>
        <button className="text-link" type="button" onClick={() => setFilter(initialFilter)}>Clear filters</button>
      </div>}
      <PagedResults page={result.page} pages={result.pages}
        compact={{ item: 'submission', range: result.range, scrollPage: true }}
        setPage={page => setFilter({ code, status, offset: (page - 1) * size })}>
        <DataTable rows={result.items} getRowKey={r => r.submission_id}
          emptyTitle={rows.length ? 'No matching students' : 'No submissions yet'}
          emptyMessage={rows.length ? 'Check the student code or submission status.' : 'Refresh after a student submits.'}
          columns={[
            { key: 'student', label: 'Student code', render: r => r.student_code },
            { key: 'language', label: 'Language', render: r => r.language === 'cpp' ? 'C++' : 'Python' },
            { key: 'status', label: 'Status', render: r => <>{statusLabel[r.status]}{r.blocker_code && <div>{r.blocker_code}</div>}</> },
            { key: 'risk', label: 'Risk', render: r => r.risk ?? (r.reason === 'NO_PEER' ? 'No peer' : '—') },
            { key: 'proposed', label: 'Proposed', render: r => r.proposed_score ?? '—' },
            { key: 'review', label: 'Similarity & Viva', render: r =>
              <Link className="text-link" to={base + '&submission=' + r.submission_id}
                state={{ fromSubmissions: base, rowIndex: start + result.items.indexOf(r) }}
                aria-label={'Review ' + r.student_code}>
                {r.max_similarity !== undefined ? r.max_similarity + '% · ' : ''}Review
              </Link> },
            { key: 'final', label: 'Published score', render: r => r.status === 'PUBLISHED'
              ? <>{r.final_score ?? '—'}<span className="table-subtext">{publicationLabel(r)}</span></> : '—' },
          ]} />
      </PagedResults>
    </Panel>
  </div>
}
