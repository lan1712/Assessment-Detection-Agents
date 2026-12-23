import type { DeliveryJob } from '../../../shared/api/v2/types.ts'
import { jobMessage } from '../../../shared/api/v2/jobMessages.ts'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { displayState, languages, stages, states } from './jobPresentation.ts'

const tones = {
  BLOCKED: 'danger', FAILED: 'danger', AUTO_RETRY: 'pending',
  QUEUED: 'neutral', RUNNING: 'info', SUCCEEDED: 'positive',
} as const

const activity = {
  JUDGE: 'Running test cases', STATIC: 'Checking source code', SIMILARITY: 'Comparing submissions',
  ASSESS: 'Calculating the proposed score', VIVA: 'Preparing Viva questions',
}

const retryTime = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh',
})

function JobDetails({ job }: { job: DeliveryJob }) {
  if (job.recovery_action === 'CONTACT_SUPPORT') return <>
    {jobMessage(job.blocker_code)}
    <span className="table-subtext">Contact support with job #{job.job_id}.</span>
  </>
  if (job.recovery_action === 'AUTO_RETRY') return <>
    {jobMessage(job.reason_code)}
    <span className="table-subtext">Next attempt: <time dateTime={job.next_retry_at}>
      {retryTime.format(new Date(job.next_retry_at))} ICT</time></span>
  </>
  if (job.state === 'QUEUED') return 'Waiting for a worker'
  if (job.state === 'RUNNING') return activity[job.stage]
  return 'Stage complete'
}

const columns: DataColumn<DeliveryJob>[] = [
  { key: 'stage', label: 'Stage', render: job => <><strong>{stages[job.stage]}</strong>
    <span className="table-subtext">{job.stage === 'SIMILARITY' ? 'Language group' : 'Submission #' + job.submission_id.slice(-8)}</span></> },
  { key: 'language', label: 'Language', render: job => languages[job.language] },
  { key: 'state', label: 'Status', render: job =>
    <StatusBadge tone={tones[displayState(job)]}>{states[displayState(job)]}</StatusBadge> },
  { key: 'attempts', label: 'Attempts', render: job => job.attempts + ' / ' + job.max_attempts },
  { key: 'details', label: 'Progress and next steps', render: job => <JobDetails job={job} /> },
]

export function JobStatusTable({ rows }: { rows: DeliveryJob[] }) {
  return <DataTable columns={columns} getRowKey={job => job.job_id} rows={rows}
    emptyTitle="No matching jobs" emptyMessage="Change a filter or clear all filters to see every job." />
}
