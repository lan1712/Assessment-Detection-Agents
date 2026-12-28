import { Link } from 'react-router'
import { useEffect, useState } from 'react'
import { readError } from '../shared/api/errors.ts'
import { AssignmentSearch } from '../shared/assignmentSearch.tsx'
import { ClassLabel, DirectoryMessage, useDirectory } from '../features/classes/ClassDirectory.tsx'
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
  useEffect(() => api.onClassesChange(() => setAttempt(n => n + 1)), [api])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setData(undefined)
    setError('')
    void loadOverview(api, role, signal).then(result => {
      if (!signal.aborted) setData(result)
    }).catch(cause => {
      if (signal.aborted) return
      setError(readError(cause))
    })
    return () => controller.abort()
  }, [api, role, attempt])

  const [search, setSearch] = useState('')
  const { matches } = useDirectory(data?.role === 'lecturer' ? data.rows : undefined, search)
  const refresh = () => setAttempt(n => n + 1)
  return <>
    <PageHeader eyebrow="Lecturer workspace" title="Overview" description="API v2 · Classes and assignment schedules."
      action={<button type="button" disabled={!data && !error} className="button button-secondary" onClick={refresh}>Refresh</button>} />
    <Panel title="My classes" className="class-overview"
      action={<Link className="text-link" to="/lecturer/classes" state={{ classFilter: search }}>
        Manage classes{data && ' (' + matches.length + ')'}
      </Link>}>
      {error ? <FeedbackState kind="error" title="List unavailable" message={error} />
        : !data ? <FeedbackState kind="loading" title="Loading" message="Checking your workspace…" />
        : !data.rows.length ? <DirectoryMessage title="No classes yet">Create your first class in Classrooms.</DirectoryMessage>
        : <>
          <AssignmentSearch label="Search classes" placeholder="Search classes" value={search} onChange={setSearch} />
          {!matches.length && <DirectoryMessage title="No matching classes">
            <button className="text-link" onClick={() => setSearch('')}>Clear search</button>
          </DirectoryMessage>}
          {matches.slice(0, 5).map(room => <Link key={room.id} className="directory-row"
            state={{ classFilter: search }} to={'/lecturer/classes?class=' + room.id}>
            <ClassLabel name={room.label} />
          </Link>)}
        </>}
    </Panel>
  </>
}
