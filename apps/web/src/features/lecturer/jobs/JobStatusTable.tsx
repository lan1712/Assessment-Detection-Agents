import { jobRows } from '../../../mocks/fixtures/jobs.ts'
import type { JobRow } from '../lecturer.types.ts'
import { DataTable, type DataColumn } from '../../../shared/components/DataTable.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { jobTone } from '../lecturerPresentation.ts'

export function JobStatusTable() {
  const columns: DataColumn<JobRow>[] = [
    { key: 'job', label: 'Job', render: (row) => <strong>{row.id}</strong> },
    { key: 'stage', label: 'Stage', render: (row) => <span className="language-tag">{row.stage}</span> },
    { key: 'state', label: 'State', render: (row) => <StatusBadge tone={jobTone(row.state)}>{row.state}</StatusBadge> },
    { key: 'updated', label: 'Updated', render: (row) => row.updated },
    { key: 'action', label: '', className: 'table-action', render: (row) => <button className="text-link" type="button">{row.state === 'FAILED' ? 'View details' : 'View'}</button> },
  ]
  return <DataTable columns={columns} getRowKey={(row) => row.id} rows={jobRows} />
}
