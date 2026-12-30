import { useTimeZone } from '../../../i18n/TimeZoneProvider.tsx'
import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import type { DeliveryJob } from '../../../shared/api/v2/types.ts'
import { jobMessage } from '../../../shared/api/v2/jobMessages.ts'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { useState } from 'react'
import { ClassModal } from '../../classes/ClassModal.tsx'
import { WorkspaceIcon } from '../../../shared/components/WorkspaceIcon.tsx'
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

function JobDetails({ job, compact, drawer }: { job: DeliveryJob; compact?: boolean; drawer?: boolean }) {
  const { formatDateTime, zone } = useTimeZone()
  const { ui } = useLanguage()
  if (job.recovery_action === 'CONTACT_SUPPORT') return <>
    {ui(jobMessage(job.blocker_code))}
    {!compact && <span className="table-subtext">{drawer ? ui('Contact support with the job ID below.') : ui('Contact support with job #') + job.job_id + '.'}</span>}
  </>
  if (job.recovery_action === 'AUTO_RETRY') return <>
    {!compact && ui(jobMessage(job.reason_code))}
    <span className="table-subtext">{ui('Next attempt:')} <time dateTime={job.next_retry_at}>
      {formatDateTime(job.next_retry_at)} ({zone})</time></span>
  </>
  if (job.state === 'QUEUED') return ui('Waiting for a worker')
  if (job.state === 'RUNNING') return ui(activity[job.stage])
  return ui('Stage complete')
}

const icons = { JUDGE: 'file', STATIC: 'tasks', ASSESS: 'book', VIVA: 'rooms', SIMILARITY: 'compare' } as const

function JobBadge({ job }: { job: DeliveryJob }) {
  const { ui } = useLanguage()
  const state = displayState(job)
  return <StatusBadge tone={tones[state]}>{ui(states[state])}</StatusBadge>
}

export function JobStatusTable({ rows, inspect }: { rows: DeliveryJob[]; inspect?: (job: DeliveryJob) => void }) {
  const { ui } = useLanguage()
  const target = (job: DeliveryJob) => job.stage === 'SIMILARITY' ? ui('Language group') : '#' + job.submission_id.slice(-8)
  const columns: DataColumn<DeliveryJob>[] = [
    { key: 'stage', label: ui('Stage'), render: job => inspect
      ? <button className="job-open" type="button" aria-haspopup="dialog"
          aria-label={ui(stages[job.stage]) + ' · ' + target(job) + ' · ' + languages[job.language]}
          onClick={() => inspect(job)}>
          <WorkspaceIcon name={icons[job.stage]} />{ui(stages[job.stage])}
        </button>
      : <><strong>{ui(stages[job.stage])}</strong>
        <span className="table-subtext">{job.stage === 'SIMILARITY' ? ui('Language group') : ui('Submission #') + job.submission_id.slice(-8)}</span></> },
    { key: 'language', label: ui('Language'), render: job => languages[job.language] },
    { key: 'state', label: ui('Status'), render: job => <JobBadge job={job} /> },
    { key: 'attempts', label: ui('Attempts'), render: job => job.attempts + ' / ' + job.max_attempts },
    { key: 'details', label: ui(inspect ? 'Processing details' : 'Progress and next steps'), render: job => <JobDetails job={job} compact={!!inspect} /> },
  ]
  if (inspect) columns.splice(1, 0, { key: 'target', label: ui('Target'), render: job => <code>{target(job)}</code> })
  return <DataTable columns={columns} getRowKey={job => job.job_id} rows={rows}
    emptyTitle={ui('No matching jobs')} emptyMessage={ui('Change a filter or clear all filters to see every job.')} />
}

export function JobDrawer({ job, rows, close }: { job: DeliveryJob; rows: DeliveryJob[]; close: () => void }) {
  const { ui } = useLanguage()
  const [notice, setNotice] = useState('')
  const related = job.submission_id ? rows.filter(r => r.submission_id === job.submission_id) : []
  async function copy() {
    try {
      await navigator.clipboard.writeText(job.job_id)
      setNotice('Job ID copied.')
    } catch {
      setNotice('Select and copy the job ID above.')
    }
  }
  return <ClassModal title={ui('Job details')} close={close}>
    <div className="job-info">
      <JobBadge job={job} />
      <p><JobDetails job={job} drawer /></p>
      {(job.blocker_code || job.reason_code) && <code>{job.blocker_code ?? job.reason_code}</code>}
    </div>
    <dl>
      <div><dt>{ui('Stage')}</dt><dd>{ui(stages[job.stage])}</dd></div>
      <div><dt>{ui('Language')}</dt><dd>{languages[job.language]}</dd></div>
      <div><dt>{ui('Generation')}</dt><dd>{job.generation}</dd></div>
      <div><dt>{ui('Attempts')}</dt><dd>{job.attempts} / {job.max_attempts}</dd></div>
    </dl>
    {related.length > 0 && <>
      <h3>{ui('This submission on this page')}</h3>
      <dl>{related.map(item => <div key={item.job_id}>
        <dt>{ui(stages[item.stage])}</dt><dd><JobBadge job={item} /></dd>
      </div>)}</dl>
      <p>{ui('Other stages may be on another page or hidden by filters.')}</p>
    </>}
    <div className="job-ids">
      {job.submission_id && <><span>{ui('Submission ID')}</span><code>{job.submission_id}</code></>}
      <span>{ui('Job ID')}</span><code>{job.job_id}</code>
    </div>
    <button className="button button-primary" type="button" onClick={copy}>{ui('Copy job ID')}</button>
    <p role="status">{ui(notice)}</p>
  </ClassModal>
}
