import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import type { JobRow } from '../lecturer.types.ts'
import { listMockJobs } from './jobs.mock.api.ts'
import { JobStatusTable } from './JobStatusTable.tsx'

export function JobMonitoringPage() {
  const [params] = useSearchParams()
  const scenario = params.get('scenario')
  const [rows, setRows] = useState<JobRow[] | null>(null)
  const [failed, setFailed] = useState(false)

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
  }, [scenario])

  return (
    <>
      <PageHeader eyebrow="Mock data" title="Job monitoring" description="High-level processing status for lecturer review." />
      <Panel title="Recent jobs" description="Job details and recovery are unavailable in this demo.">
        {failed ? (
          <FeedbackState kind="error" title="Could not load jobs" message="Mock data is unavailable." />
        ) : !rows ? (
          <FeedbackState kind="loading" title="Loading jobs" message="Retrieving mock statuses." />
        ) : rows.length === 0 ? (
          <FeedbackState kind="empty" title="No recent jobs" message="There are no mock jobs to display." />
        ) : (
          <JobStatusTable rows={rows} />
        )}
      </Panel>
    </>
  )
}
