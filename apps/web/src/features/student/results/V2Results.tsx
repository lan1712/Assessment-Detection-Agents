import { useTimeZone } from '../../../i18n/TimeZoneProvider.tsx'
import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import type { V2Client } from '../../../app/workspace.ts'
import { PagedResults } from '../../../shared/components/PagedResults.tsx'
import { DataTable } from '../../../shared/components/DataTable.tsx'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { deliveryCode } from '../../../shared/delivery.ts'
import { usePageActivity } from '../../../shared/usePageActivity.ts'
import { readError } from '../../../shared/api/errors.ts'
import { studentList, StudentListBack, type StudentList } from '../StudentListBack.tsx'
import { needsPolling, readPage, refreshResults } from './resultsV2.ts'
import './resultsV2.css'

type Props = { api: V2Client; id?: string }
type Page = Awaited<ReturnType<typeof readPage>>

export default function V2Results({ api, id }: Props) {
  const { ui } = useLanguage()
  const { state } = useLocation()
  const [params, navigate] = useSearchParams()
  const number = Number(params.get('page'))
  const page = Number.isSafeInteger(number) && number > 0 ? number : 1
  const [version, setVersion] = useState(0)
  const refresh = () => setVersion(n => n + 1)
  const activity = usePageActivity()
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => { if (event.persisted) refresh() }
    window.addEventListener('pageshow', restore)
    return () => window.removeEventListener('pageshow', restore)
  }, [])

  // Discard the old projection before reading again, including after switching tabs.
  const origin: StudentList = studentList(state) ?? {
    listPath: '/student/results', listSearch: page === 1 ? '' : '?page=' + page,
    listKey: typeof state?.listKey === 'string' ? state.listKey : undefined,
  }
  return <>
    <PageHeader eyebrow={ui('Student workspace')} title={id ? ui('Assignment result') : ui('My results')}
      description={id ? ui('Pending results update every 10 seconds. Refresh to check for grade changes.') : ui('Only published scores are visible. Pending results update every 30 seconds.')}
      action={<button type="button" className="button button-secondary" disabled={activity !== 'active'} onClick={refresh}>{ui('Refresh results')}</button>} />
    {id && <StudentListBack origin={origin} />}
    {activity === 'offline' && <p role="status">{ui('Offline. Results will refresh when you reconnect.')}</p>}
    {activity === 'active' && <Results key={page + ':' + version} api={api} id={id} page={page} origin={origin} retry={refresh}
      setPage={n => navigate({ page: String(n) })} />}
  </>
}

function Results({ api, id, page, origin, retry, setPage }: Props & {
  page: number; origin: StudentList; retry: () => void; setPage: (n: number) => void
}) {
  const { formatDateTime } = useTimeZone()
  const { ui } = useLanguage()
  const location = useLocation()
  const [data, setData] = useState<Page>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let timer: number | undefined
    // Hide a denied row immediately, even if other results are still loading.
    function hide(row: Page['rows'][number]) {
      setData(current => current && {
        ...current, rows: current.rows.map(item => item.id === row.id ? row : item),
      })
    }
    async function check(previous?: Page) {
      try {
        const next = previous
          ? { ...previous, rows: await refreshResults(api, previous.rows, signal, 'poll', hide) }
          : await readPage(api, id, page, signal)
        if (signal.aborted) return
        setData(next)
        if (next.rows.some(needsPolling))
          timer = window.setTimeout(() => void check(next), id ? 10000 : 30000)
      } catch (cause) {
        if (!signal.aborted) setError(readError(cause))
      }
    }
    void check()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [api, id, page])

  if (error) return <FeedbackState kind="error" title={ui('Results unavailable')}
    message={ui(error)} action={{ label: ui('Try again'), onClick: retry }} />
  if (!data) return <FeedbackState kind="loading" title={ui('Loading your results')} message={ui('Checking the latest publication status.')} />
  const { rows, pages } = data
  const displayTitle = (row: typeof rows[number]) => row.fallbackTitle ? ui('Delivery') + ' ' + row.id.slice(-8) : row.title
  if (id) {
    const { deadline_at, view, error: resultError, restricted } = rows[0]
    if (restricted && resultError) return <FeedbackState kind="error" title={ui(view.label)} message={ui(resultError)} />
    return <div className="student-result-v2">
      <Panel title={displayTitle(rows[0])} description={ui('Delivery ID ·') + ' ' + deliveryCode(id) + ' ' + ui('· Due') + ' ' + formatDateTime(deadline_at)}
        action={<Link className="text-link" state={origin} to={'/student/assignments/' + id}>{ui('Open assignment')}</Link>}>
        {resultError
          ? <FeedbackState kind="error" title={ui(view.label)} message={ui(resultError)} />
          : <p role="status">{ui(view.label)}</p>}
        {view.score !== undefined && <p className="published-score">{view.score} / 10</p>}
      </Panel>
      {view.score !== undefined && <>
        <Panel title={ui('Lecturer feedback')}><p>{view.teacher?.trim() || ui('No comment from your lecturer.')}</p></Panel>
        <Panel title={ui('Simulated AI feedback')}><p>{view.ai}</p></Panel>
      </>}
    </div>
  }
  return <Panel title={ui('Assignment results')} action={<Link className="text-link" to="/student/assignments">{ui('My assignments')}</Link>}>
    {rows.some(row => row.error) &&
      <p role="alert">{ui('Some results could not be loaded. Refresh results to try again.')}</p>}
    <PagedResults page={data.page} pages={pages} setPage={setPage}>
      <DataTable rows={rows} getRowKey={row => row.id}
        emptyTitle={ui('No assignments yet')} emptyMessage={ui('Results will appear here when your lecturer assigns work.')}
        columns={[
          { key: 'title', label: ui('Assignment'), render: row => row.restricted ? ui('Unavailable') :
            <><Link className="text-link" aria-label={displayTitle(row) + ui(', delivery') + ' ' + deliveryCode(row.id)}
              state={{ listKey: location.key }} to={'/student/assignments/' + row.id + '/result?page=' + data.page}>{displayTitle(row)}</Link>
              <span className="table-subtext">{ui('Delivery ID ·')} {deliveryCode(row.id)}</span></> },
          { key: 'due', label: ui('Due date'), render: row => row.restricted ? '—' : formatDateTime(row.deadline_at) },
          { key: 'status', label: ui('Status'), render: row => ui(row.view.label) },
          { key: 'score', label: ui('Published score'), render: row => row.view.score === undefined ? '—' : row.view.score + ' / 10' },
        ]} />
    </PagedResults>
  </Panel>
}
