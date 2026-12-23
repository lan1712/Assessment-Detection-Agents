import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { DeliveryJob } from '../../../shared/api/v2/types.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { filterJobs, languages, listMockJobs, stages, states, type Filters } from './jobs.mock.api.ts'
import { JobStatusTable } from './JobStatusTable.tsx'
import './job-monitor.css'

export function JobMonitoringPage() {
  const [params] = useSearchParams()
  const scenario = params.get('scenario')
  const [rows, setRows] = useState<DeliveryJob[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [filters, setFilters] = useState<Filters>({})

  useEffect(() => {
    let active = true
    setRows(null)
    setFailed(false)
    void listMockJobs({
      scenario: scenario === 'empty' || scenario === 'error' ? scenario : undefined,
    }).then(data => {
      if (active) setRows(data)
    }).catch(() => {
      if (active) setFailed(true)
    })
    return () => { active = false }
  }, [scenario, refresh])

  const visible = filterJobs(rows ?? [], filters)
  const attention = rows?.filter(job => job.recovery_action === 'CONTACT_SUPPORT').length
  const filtered = filters.state || filters.language || filters.stage

  return (
    <>
      <PageHeader eyebrow="Mock data" title="Job monitoring"
        description="Track grading by stage. A completed job does not mean the grade is published."
        action={<button className="button button-secondary" type="button" disabled={!rows && !failed}
          onClick={() => setRefresh(value => value + 1)}>Refresh</button>} />
      <Panel className="mock-jobs" title="Sample delivery · Array sum"
        description="Demo snapshot · 21 Dec 2026, 10:10 ICT · Not linked to uploaded submissions">
        {failed ? (
          <FeedbackState kind="error" title="Could not load jobs" message="Mock data is unavailable." />
        ) : !rows ? (
          <FeedbackState kind="loading" title="Loading jobs" message="Retrieving mock statuses." />
        ) : rows.length === 0 ? (
          <FeedbackState kind="empty" title="No jobs yet" message="Jobs will appear here when grading starts." />
        ) : (
          <>
            <div className="job-stages" role="group" aria-label="Stage">
              {Object.entries({ '': 'All stages', ...stages }).map(([stage, label]) =>
                <button type="button" key={stage} aria-pressed={(filters.stage ?? '') === stage}
                  onClick={() => setFilters({ ...filters, stage })}>
                  {label} <span>{filterJobs(rows, { ...filters, stage }).length}</span>
                </button>)}
            </div>
            <div className="job-filters">
              <label className="assignment-status-filter">Status
                <select value={filters.state ?? ''} onChange={event => setFilters({ ...filters, state: event.target.value })}>
                  <option value="">All statuses</option>
                  {Object.entries(states).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
              <label className="assignment-status-filter">Language
                <select value={filters.language ?? ''} onChange={event => setFilters({ ...filters, language: event.target.value })}>
                  <option value="">All languages</option>
                  {Object.entries(languages).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
              {filtered && <button type="button" className="text-link" onClick={() => setFilters({})}>Clear filters</button>}
              <span role="status">{visible.length} of {rows.length} jobs
                {!filtered && !!attention && <strong> · {attention} need support</strong>}
              </span>
            </div>
            <JobStatusTable rows={visible} />
          </>
        )}
      </Panel>
    </>
  )
}
