import { Link, useSearchParams } from 'react-router'
import { studentResult } from '../shared/api/v2/student.ts'
import type { StudentResult } from '../shared/api/v2/types.ts'
import { PageHeader } from '../shared/components/PageHeader.tsx'
import { Panel } from '../shared/components/Panel.tsx'
import { StatusBadge } from '../shared/components/StatusBadge.tsx'
import { formatDateTime, formatScore } from '../shared/display.ts'
import { normalize } from '../shared/normalize.ts'
import { labels } from './languages.ts'
import { examples, presentation, type ResultRow } from './studentResults.ts'
import './studentResults.css'

export function ResultSummary({ result }: { result: StudentResult }) {
  let current: StudentResult
  try { current = studentResult(result) }
  catch { return <p role="alert">Result unavailable. Try again later.</p> }
  const [label, tone, message] = presentation[current.status]
  return <div className="result-summary">
    <StatusBadge tone={tone}>{label}</StatusBadge>
    {current.status !== 'PUBLISHED' ? <p>{message}</p> : <>
      <strong className="result-score">{formatScore(current.final_score)} <small>/ 10</small></strong>
      <details>
        <summary>View feedback</summary>
        <p><strong>AI feedback</strong>{current.ai_feedback}</p>
        {current.teacher_feedback && <p><strong>Lecturer feedback</strong>{current.teacher_feedback}</p>}
      </details>
    </>}
  </div>
}

export function StudentResults({ rows, assignmentId }: { rows: ResultRow[]; assignmentId?: string }) {
  const [params, setParams] = useSearchParams()
  const demo = !assignmentId && params.get('view') === 'examples'
  const source = assignmentId ? rows.filter(row => row.id === assignmentId) : demo ? examples : rows
  const q = assignmentId ? '' : params.get('q') ?? ''
  const status = params.get('status') ?? ''
  const active = !assignmentId && source.some(row => row.result.status === status) ? status : ''
  const visible = source.filter(row => (!active || row.result.status === active) &&
    normalize(row.title + ' ' + (row.className ?? 'General')).includes(normalize(q)))
  function update(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  return <>
    <PageHeader eyebrow={demo ? 'Mock examples' : 'Student workspace'} title={demo ? 'Result examples' : 'My results'}
      description={demo ? 'Synthetic examples only. These scores do not belong to your submissions.'
        : 'Only published results show a score and feedback.'}
      action={<Link className="button button-secondary" to={demo || assignmentId ? '/student/results' : '/student/results?view=examples'}>
        {demo || assignmentId ? 'My results' : 'View examples'}
      </Link>} />
    {!source.length ? <Panel title={assignmentId ? 'Result unavailable' : 'No submissions yet'}
      description={assignmentId ? 'There is no submission available for this assignment.' : 'Submit an assignment to track it here.'}>
      <Link className="text-link" to="/student/assignments">My assignments</Link>
    </Panel> : <Panel className="mock-results" title={demo ? 'Sample assignments' : 'My submissions'}
      action={<span role="status">{visible.length} of {source.length} shown</span>}>
      {!assignmentId && <div className="result-filters">
        <label className="field">Search<input type="search" placeholder="Assignment or class" value={q}
          onChange={e => update('q', e.target.value)} /></label>
        <label className="field">Status<select value={active} onChange={e => update('status', e.target.value)}>
          <option value="">All statuses</option>
          {[...new Set(source.map(row => row.result.status))].map(key =>
            <option key={key} value={key}>{presentation[key][0]}</option>)}
        </select></label>
      </div>}
      {!visible.length && <p>No matching results. <button className="text-link" type="button"
        onClick={() => setParams(demo ? { view: 'examples' } : {}, { replace: true })}>Clear filters</button></p>}
      {visible.map(row => <article className="mock-result" key={row.id}>
        <div>
          <h3>{demo ? row.title : <Link className="text-link" to={'/student/assignments/' + encodeURIComponent(row.id)}>{row.title}</Link>}</h3>
          <p>{row.className ?? 'General'} · {labels[row.language]}</p>
          {row.deadline && <p>Deadline: {formatDateTime(row.deadline)}</p>}
        </div>
        <ResultSummary result={row.result} />
      </article>)}
    </Panel>}
  </>
}
