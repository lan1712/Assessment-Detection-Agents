import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { UserRole } from '../../app/navigation.ts'
import type { V2Client } from '../../app/workspace.ts'
import type { Classroom, Member } from '../../shared/api/v2/types.ts'
import { PageHeader } from '../../shared/components/PageHeader.tsx'
import { Panel } from '../../shared/components/Panel.tsx'
import { className, classroomError, studentCodes } from './classroom.ts'
import '../../mocks/classes.css'
import './classroom.css'

type Props = { api: V2Client; role: UserRole }

function useWrite(kind: 'join' | 'write') {
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  function clear() { setError(''); setMessage('') }
  async function run(action: () => Promise<string>, operation: 'join' | 'write' | 'invite' = kind) {
    if (lock.current) return
    lock.current = true
    clear()
    setBusy(true)
    try { setMessage(await action()) }
    catch (cause) { setError(classroomError(cause, operation)) }
    finally { lock.current = false; setBusy(false) }
  }
  const notice = error ? <p role="alert" className="field-error">{error}</p>
    : message ? <p role="status" className="class-notice">{message}</p> : null
  return { busy, run, clear, notice }
}

function JoinClass({ api }: Pick<Props, 'api'>) {
  const [code, setCode] = useState('')
  const { busy, run, clear, notice } = useWrite('join')
  return <>
    <PageHeader eyebrow="Student workspace" title="Join class"
      description="Use the latest code from your lecturer. Joining a class does not add past assignments." />
    <Panel title="Class invitation" className="v2-join">
      <form className="class-form" onSubmit={event => {
        event.preventDefault()
        void run(async () => {
          const room = await api.joinClass({ join_code: code.trim() }, crypto.randomUUID())
          setCode('')
          return 'You joined ' + room.name + '.'
        })
      }}>
        <label className="field">Class code
          <input required autoComplete="off" spellCheck={false} disabled={busy} value={code}
            placeholder="Paste the code from your lecturer" onChange={e => { clear(); setCode(e.target.value) }} />
        </label>
        <button className="button button-primary" disabled={busy || !code.trim()}>{busy ? 'Joining…' : 'Join class'}</button>
        {notice}
        <Link className="text-link" to="/student/assignments">View my assignments</Link>
      </form>
    </Panel>
  </>
}

function LecturerClasses({ api }: Pick<Props, 'api'>) {
  const [rooms, setRooms] = useState<Classroom[]>()
  const [selected, select] = useState('')
  const [name, setName] = useState('')
  const [attempt, refresh] = useState(0)
  const [error, setError] = useState('')
  const write = useWrite('write')
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setRooms(undefined)
    setError('')
    void api.listClasses(signal).then(list => {
      if (!signal.aborted) setRooms(list)
    }).catch(cause => { if (!signal.aborted) setError(classroomError(cause, 'read')) })
    return () => controller.abort()
  }, [api, attempt])
  const active = rooms?.find(room => room.id === selected) ?? rooms?.[0]
  return <>
    <PageHeader eyebrow="Lecturer workspace" title="Classrooms"
      description="Manage students and invite them before assigning work."
      action={<button className="button button-secondary" disabled={write.busy || (!rooms && !error)}
        onClick={() => { write.clear(); refresh(n => n + 1) }}>Refresh classes</button>} />
    <fieldset className="v2-classes" disabled={write.busy} aria-busy={write.busy}>
      {write.notice}
      <div className="class-grid">
        <div>
          <Panel title="Create class">
            <form className="class-form" onSubmit={event => {
              event.preventDefault()
              void write.run(async () => {
                const room = await api.createClass({ name: className(name) }, crypto.randomUUID())
                setRooms(list => [room, ...(list ?? [])])
                select(room.id)
                setName('')
                return 'Class created.'
              })
            }}>
              <label className="field">Class name
                <input required aria-invalid={name.trim().length > 160} aria-describedby={name.trim().length > 160 ? 'create-name-error' : undefined} value={name} placeholder="e.g. Algorithms 01" onChange={e => setName(e.target.value)} />
              </label>
              {name.trim().length > 160 && <span id="create-name-error" role="alert" className="field-error">Class name cannot exceed 160 characters.</span>}
              <button className="button button-primary" disabled={!rooms || !name.trim() || name.trim().length > 160}>Create class</button>
            </form>
          </Panel>
          <Panel title={rooms ? 'Your classes (' + rooms.length + ')' : 'Your classes'}>
            {error ? <p role="alert" className="field-error">{error}</p> : !rooms ? <p role="status">Loading classes…</p>
              : !rooms.length ? <p className="class-hint">Create a class to invite students.</p>
              : <div className="class-list">{rooms.map(room =>
                <button key={room.id} aria-pressed={active?.id === room.id}
                  onClick={() => { write.clear(); select(room.id) }}>{room.name}
                  {rooms.some(other => other.name === room.name && other.id !== room.id) && ' · ' + room.id.slice(-6)}
                </button>)}</div>}
          </Panel>
        </div>
        {active && <Roster key={active.id} room={active} api={api} run={write.run}
          rename={updated => setRooms(list => list?.map(r => r.id === active.id ? updated : r))} />}
      </div>
    </fieldset>
  </>
}

function Roster({ room, api, run, rename }: {
  room: Classroom; api: V2Client; run: ReturnType<typeof useWrite>['run']; rename: (room: Classroom) => void
}) {
  const [name, setName] = useState(room.name)
  const [invite, setInvite] = useState('')
  const [copy, setCopy] = useState('')
  const [codes, setCodes] = useState('')
  const [members, setMembers] = useState<Member[]>()
  const [error, setError] = useState('')
  const [revision, refresh] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setError('')
    setMembers(undefined)
    void api.listMembers(room.id, signal).then(list => {
      if (!signal.aborted) setMembers(list)
    }).catch(cause => { if (!signal.aborted) setError(classroomError(cause, 'read')) })
    return () => controller.abort()
  }, [api, room.id, revision])

  function change(action: 'ADD' | 'REMOVE', value: string) {
    void run(async () => {
      const student_codes = action === 'ADD' ? studentCodes(value) : [value]
      await api.editMembers(room.id, { action, student_codes }, crypto.randomUUID())
      if (action === 'ADD') setCodes('')
      refresh(n => n + 1)
      return action === 'ADD' ? 'Class membership updated.' : 'Student removed from this class.'
    })
  }

  return <div>
    <Panel title={room.name}>
      <form className="class-form" onSubmit={event => {
        event.preventDefault()
        void run(async () => {
          const updated = await api.editClass(room.id, { name: className(name) })
          rename(updated)
          setName(updated.name)
          return 'Class renamed.'
        })
      }}>
        <label className="field">Edit class name
          <input required aria-invalid={name.trim().length > 160} aria-describedby={name.trim().length > 160 ? 'edit-name-error' : undefined} value={name} onChange={e => setName(e.target.value)} />
        </label>
        {name.trim().length > 160 && <span id="edit-name-error" role="alert" className="field-error">Class name cannot exceed 160 characters.</span>}
        <button className="button button-secondary" disabled={!name.trim() || name.trim().length > 160 || name.trim() === room.name}>Rename class</button>
      </form>
      <div className="class-invite">
        <div><strong>Class code</strong>
          <p className="class-hint">Valid for 24 hours. A new code replaces the previous one. Copy it before leaving this class.</p>
          {invite && <code>{invite}</code>}
        </div>
        {invite && <button className="button button-secondary" onClick={async () => {
          try { await navigator.clipboard.writeText(invite); setCopy('Copied') }
          catch { setCopy('Select the code to copy it manually.') }
        }}>Copy code</button>}
        {copy && <span role="status">{copy}</span>}
        <button className="button button-secondary" onClick={() => {
          if (!window.confirm('Generate a code for ' + room.name + '? Any previous code will stop working.')) return
          void run(async () => {
            setInvite('')
            setCopy('')
            const result = await api.issueJoinCode(room.id, crypto.randomUUID())
            setInvite(result.join_code)
            return 'Class code generated.'
          }, 'invite')
        }}>Generate code</button>
      </div>
    </Panel>
    <Panel title={members ? 'Students (' + members.length + ')' : 'Students'}
      action={<button className="text-link" disabled={!members && !error} onClick={() => refresh(n => n + 1)}>Refresh roster</button>}>
      <form className="class-form" onSubmit={e => { e.preventDefault(); change('ADD', codes) }}>
        <label className="field">Student codes
          <textarea required rows={2} placeholder="Up to 40 codes, 40 characters each. Separate with commas or new lines." value={codes}
            onChange={e => setCodes(e.target.value)} />
        </label>
        <button className="button button-primary" disabled={!members || !codes.trim()}>Add students</button>
      </form>
      {error ? <p role="alert" className="field-error">{error}</p> : !members ? <p role="status">Loading students…</p>
        : !members.length ? <p className="class-hint">No students yet.</p>
        : <ul className="class-members">{members.map(member => <li key={member.student_id}>
          <span><strong>{member.display_name}</strong> · {member.student_code}</span>
          <button type="button" className="text-link" aria-label={'Remove ' + member.student_code} onClick={() => {
            if (window.confirm('Remove ' + member.student_code + ' from ' + room.name + '? Existing deliveries will not change.'))
              change('REMOVE', member.student_code)
          }}>Remove</button>
        </li>)}</ul>}
    </Panel>
  </div>
}

export default function V2Classes({ api, role }: Props) {
  return role === 'lecturer' ? <LecturerClasses api={api} /> : <JoinClass api={api} />
}
