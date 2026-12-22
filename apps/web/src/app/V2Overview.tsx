import { Link } from 'react-router'
import { useEffect, useState } from 'react'
import { ApiError } from '../shared/api/errors.ts'
import { DataTable } from '../shared/components/DataTable.tsx'
import { FeedbackState } from '../shared/components/FeedbackState.tsx'
import { PageHeader } from '../shared/components/PageHeader.tsx'
import { Panel } from '../shared/components/Panel.tsx'
import { formatDateTime } from '../shared/display.ts'
import { loadOverview, type V2Client } from './workspace.ts'
import type { UserRole } from './navigation.ts'

type Overview = Awaited<ReturnType<typeof loadOverview>>

export function V2Overview({ api, role }: { api: V2Client; role: UserRole }) {
  const [data, setData] = useState<Overview>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setData(undefined)
    setError('')
    void loadOverview(api, role, signal).then(result => {
      if (!signal.aborted) setData(result)
    }).catch(cause => {
      if (signal.aborted) return
      setError(cause instanceof ApiError && cause.status === 403
        ? 'You do not have permission to view this list.'
        : 'Could not load this list. Check your connection and try again.')
    })
    return () => controller.abort()
  }, [api, role, attempt])

  const refresh = () => setAttempt(n => n + 1)
  const lecturer = role === 'lecturer'
  return <>
    <PageHeader eyebrow={lecturer ? 'Lecturer workspace' : 'Student workspace'} title="Overview" description="API v2 · Classes and assignment schedules."
      action={<button type="button" disabled={!data && !error} className="button button-secondary" onClick={refresh}>Refresh</button>} />
    <Panel title={lecturer ? 'My classes' : 'My assignments'}
      action={<Link className="text-link" to={'/' + role + '/classes'}>{lecturer ? 'Manage classes' : 'Join class'}</Link>}>
      {error ? <FeedbackState kind="error" title="List unavailable" message={error} />
        : !data ? <FeedbackState kind="loading" title="Loading" message="Checking your workspace…" />
        : data.role === 'lecturer' ? <DataTable rows={data.rows} getRowKey={row => row.id}
          emptyTitle="No classes yet" emptyMessage="Your classes will appear here."
          columns={[{ key: 'name', label: 'Class', render: row => row.name }]} />
        : <DataTable rows={data.rows} getRowKey={row => row.id}
          emptyTitle="No assignments yet" emptyMessage="Assignments shared with you will appear here."
          columns={[
            { key: 'id', label: 'Delivery ID', render: row => <Link className="text-link" to={'/student/assignments/' + row.id}>{row.id}</Link> },
            { key: 'status', label: 'Delivery status', render: row => row.status },
            { key: 'opens', label: 'Opens', render: row => formatDateTime(row.opens_at) },
            { key: 'deadline', label: 'Due date', render: row => formatDateTime(row.deadline_at) },
          ]} />}
    </Panel>
  </>
}
