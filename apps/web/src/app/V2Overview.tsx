import { Link } from 'react-router'
import { useEffect, useState } from 'react'
import { ApiError } from '../shared/api/errors.ts'
import { DataTable } from '../shared/components/DataTable.tsx'
import { FeedbackState } from '../shared/components/FeedbackState.tsx'
import { PageHeader } from '../shared/components/PageHeader.tsx'
import { Panel } from '../shared/components/Panel.tsx'
import { loadOverview, type V2Client } from './workspace.ts'
import { StudentCatalog, type View } from '../features/student/assignments/StudentCatalog.tsx'
import type { UserRole } from './navigation.ts'

type Overview = Awaited<ReturnType<typeof loadOverview>>

export function V2Overview({ api, role, view = 'overview' }: { api: V2Client; role: UserRole; view?: View }) {
  return role === 'student' ? <StudentCatalog api={api} view={view} /> : <LecturerOverview api={api} />
}

function LecturerOverview({ api }: { api: V2Client }) {
  const role = 'lecturer'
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
  return <>
    <PageHeader eyebrow="Lecturer workspace" title="Overview" description="API v2 · Classes and assignment schedules."
      action={<button type="button" disabled={!data && !error} className="button button-secondary" onClick={refresh}>Refresh</button>} />
    <Panel title="My classes"
      action={<Link className="text-link" to={'/' + role + '/classes'}>Manage classes</Link>}>
      {error ? <FeedbackState kind="error" title="List unavailable" message={error} />
        : !data ? <FeedbackState kind="loading" title="Loading" message="Checking your workspace…" />
        : data.role === 'lecturer' ? <DataTable rows={data.rows} getRowKey={row => row.id}
          emptyTitle="No classes yet" emptyMessage="Your classes will appear here."
          columns={[{ key: 'name', label: 'Class', render: row => row.name }]} />
        : null}
    </Panel>
  </>
}
