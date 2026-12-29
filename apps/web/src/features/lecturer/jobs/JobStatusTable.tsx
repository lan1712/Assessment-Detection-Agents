import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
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
  const { ui } = useLanguage()
  if (job.recovery_action === 'CONTACT_SUPPORT') return <>
    {ui(jobMessage(job.blocker_code))}
    <span className="table-subtext">{ui('Contact support with job #')}{job.job_id}.</span>
  </>
  if (job.recovery_action === 'AUTO_RETRY') return <>
    {ui(jobMessage(job.reason_code))}
    <span className="table-subtext">{ui('Next attempt:')} <time dateTime={job.next_retry_at}>
      {retryTime.format(new Date(job.next_retry_at))} ICT</time></span>
  </>
  if (job.state === 'QUEUED') return ui('Waiting for a worker')
  if (job.state === 'RUNNING') return ui(activity[job.stage])
  return ui('Stage complete')
}

const columns = (ui: (text: string) => string): DataColumn<DeliveryJob>[] => [
  { key: 'stage', label: ui('Stage'), render: job => <><strong>{ui(stages[job.stage])}</strong>
    <span className="table-subtext">{job.stage === 'SIMILARITY' ? ui('Language group') : ui('Submission #') + job.submission_id.slice(-8)}</span></> },
  { key: 'language', label: ui('Language'), render: job => languages[job.language] },
  { key: 'state', label: ui('Status'), render: job =>
    <StatusBadge tone={tones[displayState(job)]}>{ui(states[displayState(job)])}</StatusBadge> },
  { key: 'attempts', label: ui('Attempts'), render: job => job.attempts + ' / ' + job.max_attempts },
  { key: 'details', label: ui('Progress and next steps'), render: job => <JobDetails job={job} /> },
]

export function JobStatusTable({ rows }: { rows: DeliveryJob[] }) {
  const { ui } = useLanguage()
  return <DataTable columns={columns(ui)} getRowKey={job => job.job_id} rows={rows}
    emptyTitle={ui('No matching jobs')} emptyMessage={ui('Change a filter or clear all filters to see every job.')} />
}
