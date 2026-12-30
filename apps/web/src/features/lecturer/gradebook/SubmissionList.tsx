import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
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
  evidence?: boolean
  oral?: boolean
  rows: GradebookRow[]
  base: string
  filter: SubmissionFilter
  setFilter: (next: SubmissionFilter) => void
}

export function SubmissionList({ evidence, oral, rows, base, filter, setFilter }: Props) {
  const { ui, language } = useLanguage()
  const vi = language === 'vi'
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
    <Panel title={evidence ? (vi ? 'Chọn bài nộp' : 'Select a submission') : ui('Submissions (') + rows.length + ')'} description={ui('Risk, proposed scores and similarity percentages are simulated.')}>
      {!evidence && <div className="gb-tabs">
        {['', 'PENDING_REVIEW', 'MEET_LECTURER', 'PUBLISHED'].map(key => {
          const count = key ? rows.filter(r => r.status === key).length : rows.length
          return count > 0 && <button key={key} type="button" data-filter={key} aria-pressed={status === key}
            onClick={() => setFilter({ code, status: key, offset: 0 })}>
            {key ? ui(statusLabel[key as GradebookRow['status']]) : (vi ? 'Tất cả' : 'All submissions')} <span>{count}</span>
          </button>
        })}
      </div>}
      <div className="submission-tools">
        <AssignmentSearch label={ui('Student code')} placeholder={ui('Search by student code')} value={code}
          onChange={value => setFilter({ code: value, status, offset: 0 })} />
        <select className="submission-status" aria-label={ui('Submission status')} value={status}
          onChange={e => setFilter({ code, status: e.target.value, offset: 0 })}>
          <option value="">{ui('All statuses')}</option>
          {Object.entries(statusLabel).map(([key, label]) => (key === status || statuses.has(key as GradebookRow['status'])) &&
            <option key={key} value={key}>{ui(label)}</option>)}
        </select>
      </div>
      {(term || status) && <div className="submission-count">
        <span role="status">{matches.length} {ui('of')} {rows.length} {ui('submissions')}</span>
        <button className="text-link" type="button" onClick={() => setFilter(initialFilter)}>{ui('Clear filters')}</button>
      </div>}
      <PagedResults page={result.page} pages={result.pages}
        compact={{ item: 'submission', range: result.range, scrollPage: true }}
        setPage={page => setFilter({ code, status, offset: (page - 1) * size })}>
        <DataTable rows={result.items} getRowKey={r => r.submission_id}
          emptyTitle={rows.length ? ui('No matching students') : ui('No submissions yet')}
          emptyMessage={rows.length ? ui('Check the student code or submission status.') : ui('Refresh after a student submits.')}
          columns={[
            { key: 'student', label: ui('Student code'), render: r => r.student_code },
            { key: 'language', label: ui('Language'), render: r => r.language === 'cpp' ? 'C++' : 'Python' },
            { key: 'status', label: ui('Status'), render: r => <><span className={'gb-badge ' + r.status}>{ui(statusLabel[r.status])}</span>{r.blocker_code && <div>{r.blocker_code}</div>}</> },
            { key: 'maximum', label: vi ? 'Tương đồng cao nhất' : 'Max similarity', render: r => <Maximum row={r} /> },
            { key: 'risk', label: ui('Risk'), render: r => ui(r.risk ?? (r.reason === 'NO_PEER' ? 'No peer' : '—')) },
            ...(evidence ? [] : [
              { key: 'proposed', label: ui('Proposed'), render: (r: GradebookRow) => r.proposed_score ?? '—' },
              { key: 'final', label: ui('Published score'), render: (r: GradebookRow) => r.status === 'PUBLISHED'
                ? <>{r.final_score ?? '—'}<span className="table-subtext">{ui(publicationLabel(r) ?? '')}</span></> : '—' },
            ]),
            { key: 'review', label: '', render: r =>
              <Link className="text-link" to={base + '&submission=' + r.submission_id + (oral ? '#viva' : '')}
                onClick={event => {
                  if (oral && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey)
                    setFilter({ ...filter, review: { id: r.submission_id, index: start + result.items.indexOf(r) } })
                }}
                state={{ fromSubmissions: base, rowIndex: start + result.items.indexOf(r) }}
                aria-label={(evidence ? (vi ? 'Mở' : 'Open') : ui('Review')) + ' ' + r.student_code}>
                {evidence ? (vi ? 'Mở' : 'Open') : ui('Review')}
              </Link> },

          ]} />
      </PagedResults>
    </Panel>
  </div>
}

export function Maximum({ row }: { row: GradebookRow }) {
  return row.max_similarity === undefined ? '—' : <span className="gb-percent">
    <meter aria-hidden="true" min={0} max={100} value={row.max_similarity} />{row.max_similarity}%
  </span>
}
