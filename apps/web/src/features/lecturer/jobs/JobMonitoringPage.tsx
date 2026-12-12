import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { JobStatusTable } from './JobStatusTable.tsx'

export function JobMonitoringPage() {
  return <><PageHeader eyebrow="Assessment · synthetic demo" title="Job monitoring" description="High-level processing status for lecturer review." /><div className="risk-banner risk-banner-neutral"><strong>Background processing</strong><span>Internal execution metadata is intentionally omitted from this UI.</span></div><Panel title="Recent jobs" description="Synthetic rows · status labels only."><JobStatusTable /><p className="table-footer-note">Recovery actions require an authorized backend flow and are not available in this prototype.</p></Panel></>
}
