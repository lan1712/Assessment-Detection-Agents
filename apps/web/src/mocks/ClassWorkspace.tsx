import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '../shared/components/PageHeader.tsx'
import { Panel } from '../shared/components/Panel.tsx'
import { change, mine, parseClasses, type Action, type Actor, type Room } from './classes.ts'
import './classes.css'

import { roomsKey, updateRooms, withStoreLock } from './sharedStore.ts'
import { useMockStore } from './useMockStore.ts'

export default function ClassWorkspace({ actor }: { actor: Actor }) {
  const revision = useMockStore()
  const [rooms, setRooms] = useState<Room[]>([])
  const [selected, select] = useState('')
  const [entry, setEntry] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [unavailable, setUnavailable] = useState(false)
  const lecturer = actor.role === 'lecturer'
  const list = mine(rooms, actor)
  const active = list.find(row => row.id === selected) ?? list[0]
  const room = lecturer ? rooms.find(row => row.id === active?.id) : undefined

  useEffect(() => {
    if (revision <= 0) return
    try { setRooms(parseClasses(localStorage.getItem(roomsKey))) } catch { setUnavailable(true) }
  }, [revision])

  async function apply(action: Action, message: string) {
    setNotice('')
    setError('')
    let next: Room[]
    try { next = await withStoreLock(() => updateRooms(localStorage, current => change(current, actor, action))) }
    catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update this class.')
      return false
    }
    if (action.type === 'create') select(next[0].id)
    setRooms(next)
    setNotice(message)
    return true
  }

  return <>
    <PageHeader eyebrow="Mock data" action={lecturer && <Link className="button button-primary" to="/lecturer/deliveries">Assign to classes</Link>} title={lecturer ? 'Classrooms' : 'My classes'}
      description={lecturer ? 'Manage your rosters and invite students with a class code.'
        : 'Enter the code from your lecturer to join a class.'} />
    {error && <p role="alert" className="field-error">{error}</p>}
    {notice && <p role="status" className="class-notice">{notice}</p>}
    {unavailable || revision < 0 ? <p role="alert">Cannot read class data. Check storage in this browser.</p> :
    <div className="class-grid">
      <div>
        <Panel title={lecturer ? 'Create class' : 'Join class'}>
          <form className="class-form" onSubmit={async event => {
            event.preventDefault()
            const ok = lecturer ? apply({ type: 'create', name: entry }, 'Class created.')
              : apply({ type: 'join', code: entry }, 'You joined the class.')
            if (await ok) setEntry('')
          }}>
            <label className="field">{lecturer ? 'Class name' : 'Class code'}
              <input required name="entry" value={entry} maxLength={lecturer ? 120 : 16}
                placeholder={lecturer ? 'e.g. Algorithms 01' : '8-character code'}
                onChange={event => setEntry(event.target.value)} />
            </label>
            <button className="button button-primary">{lecturer ? 'Create class' : 'Join class'}</button>
          </form>
        </Panel>
        {lecturer && list.length > 0 && <Panel title={'Your classes (' + list.length + ')'}>
          <div className="class-list">{list.map(row =>
            <button type="button" key={row.id} aria-pressed={active.id === row.id}
              onClick={() => { select(row.id); setNotice(''); setError('') }}>{row.name}</button>)}</div>
        </Panel>}
      </div>
      <div>
        {room ? <Roster key={room.id} room={room} apply={apply} /> :
          <Panel title={lecturer ? 'Class roster' : 'Enrolled classes (' + list.length + ')'}>
            {!list.length ? <p className="class-hint">{lecturer ? 'Create your first class to add students or generate a join code.'
              : 'You have not joined any classes in this browser.'}</p> :
              <ul className="class-members">{list.map(row => <li key={row.id}><strong>{row.name}</strong>
                <span className="status-badge tone-positive">Enrolled</span></li>)}</ul>}
          </Panel>}
      </div>
    </div>}
  </>
}

function Roster({ room, apply }: { room: Room; apply: (action: Action, message: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(room.name)
  const [codes, setCodes] = useState('')
  const { id, code, members } = room
  return <>
    <Panel title={room.name} action={!editing && <button className="text-link" type="button"
      onClick={() => { setName(room.name); setEditing(true) }}>Rename</button>}>
      {editing && <form className="class-form" onSubmit={async event => {
        event.preventDefault()
        if (await apply({ type: 'rename', id, name }, 'Class renamed.')) setEditing(false)
      }}>
        <label className="field">New class name<input required name="rename" maxLength={120} value={name}
          onChange={event => setName(event.target.value)} /></label>
        <div><button className="button button-primary">Save</button>
          <button type="button" className="text-link" onClick={() => setEditing(false)}>Cancel</button></div>
      </form>}
      <div className="class-invite">
        <div>Class code{code && <code>{code}</code>}</div>
        <button className="button button-secondary" type="button" onClick={() => {
          if (!code || window.confirm('Replace this code? The old code will stop working.'))
            apply({ type: 'issue', id }, 'Class code ready.')
        }}>{code ? 'Replace code' : 'Generate code'}</button>
      </div>
      <p className="class-hint">Open My classes in a Student tab in the same browser and enter this code.</p>
    </Panel>
    <Panel title={'Students (' + members.length + ')'}>
      <form className="class-form" onSubmit={async event => {
        event.preventDefault()
        if (await apply({ type: 'add', id, codes }, 'Roster updated.')) setCodes('')
      }}>
        <label className="field">Student codes
          <textarea required name="codes" rows={2} value={codes} placeholder="00123, student.demo"
            onChange={event => setCodes(event.target.value)} />
        </label>
        <p className="class-hint">Use mock usernames separated by commas or new lines.</p>
        <button className="button button-primary">Add students</button>
      </form>
      <ul className="class-members">{members.map(member => <li key={member}>
        <strong>{member}</strong>
        <button className="text-link" type="button" aria-label={'Remove ' + member} onClick={() => {
          if (window.confirm('Remove ' + member + '?' + (code ? ' This will also revoke the current class code.' : '')))
            apply({ type: 'remove', id, member }, code ? 'Student removed. Class code revoked.' : 'Student removed.')
        }}>Remove</button>
      </li>)}</ul>
    </Panel>
  </>
}
