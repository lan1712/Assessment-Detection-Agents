import { formatDateTime } from '../../../shared/display.ts'
import { useState } from 'react'
import { Panel } from '../../../shared/components/Panel.tsx'
import { RefreshStatus } from '../../../shared/components/RefreshStatus.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import type { usePolling } from '../../../shared/usePolling.ts'
import { jobLabel, jobTone, latestJobs } from '../lecturerPresentation.ts'
import type { ReviewDetail } from '../submissions/review.api.ts'
import { timeline } from './monitoring.ts'

type Props = {
  detail: ReviewDetail
  beforeDeadline: boolean
  updated: number
  polling: ReturnType<typeof usePolling>
  sourceAvailable: boolean
  reload: () => void
}

const states = ['PENDING_DISPATCH', 'QUEUED', 'RUNNING', 'RETRY_WAIT', 'SUCCEEDED', 'FAILED'] as const

export function ProcessingTimeline({ detail, beforeDeadline, updated, polling, sourceAvailable, reload }: Props) {
  const [filter, setFilter] = useState('ALL')
  const latest = latestJobs(detail)
  const jobs = detail.jobs.filter(job => filter === 'ALL' || job.state === filter)
  const [received, judge, analysis, ...remaining] = timeline(detail, beforeDeadline)
  function step(item: typeof received) {
    return <div className="timeline-step">
      <strong>{item.title}</strong>
      <StatusBadge tone={item.tone}>{item.status}</StatusBadge>
      {item.description && <span className="timeline-caption">{item.description}</span>}
    </div>
  }
  return <section id="jobs" tabIndex={-1} aria-label="Submission processing">
    <Panel title="Processing timeline" description={'Last checked ' + formatDateTime(updated, true)}
      action={<RefreshStatus {...polling} />}>
      <ol className="job-timeline">
        <li>{step(received)}</li>
        <li><span className="timeline-caption">Independent checks</span>
          <div className="parallel-checks">{step(judge)}{step(analysis)}</div>
        </li>
        {remaining.map(item => <li key={item.title}>{step(item)}</li>)}
      </ol>
      <div className="evidence-links">
        {sourceAvailable ? <a className="text-link" href="#matched-code">View source</a> :
          <button type="button" className="button button-secondary" onClick={reload}>Reload source</button>}
        <a className="text-link" href="#grading">Review submission</a>
      </div>
      <details className="job-technical">
        <summary>Technical details ({detail.jobs.length})</summary>
        <p className="body-copy">Submission jobs only. Batch scans may not appear here. Earlier generations are shown for reference.</p>
        {detail.assessment_blocker && <p role="alert">Assessment blocked · {detail.assessment_blocker.code}</p>}
        <label className="gradebook-filter">Job status
          <select value={filter} onChange={event => setFilter(event.target.value)}>
            <option value="ALL">All states</option>
            {states.map(state => <option key={state} value={state}>{jobLabel(state)}</option>)}
          </select>
        </label>
        {!jobs.length && <p className="body-copy">{detail.jobs.length ? 'No matching jobs.' : 'No submission jobs reported.'}</p>}
        {jobs.map(job => <div className="detail-pair" key={job.id}>
          <span>{job.stage} · generation {job.generation}{latest.get(job.stage) !== job && ' (previous)'}</span>
          <StatusBadge tone={latest.get(job.stage) === job ? jobTone(job.state) : 'neutral'}>{job.state}</StatusBadge>
        </div>)}
      </details>
    </Panel>
  </section>
}
