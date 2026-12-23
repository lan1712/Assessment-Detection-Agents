import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '../shared/components/PageHeader.tsx'
import { Panel } from '../shared/components/Panel.tsx'
import { StatusBadge } from '../shared/components/StatusBadge.tsx'
import { assign, localDate, phase, readSchedule, reschedule, utc, type Scheduled } from './deliveries.ts'
import { scheduleKey, withStoreLock } from './sharedStore.ts'
import { useMockStore, useScheduleClock } from './useMockStore.ts'
import './deliveries.css'

function Fields({ row }: { row?: Scheduled }) {
  return <div className="schedule-fields">
    {!row && <label className="field">Opens
      <input type="datetime-local" name="opens" required defaultValue={localDate(Date.now())} />
    </label>}
    <label className="field">Deadline
      <input type="datetime-local" name="deadline" required defaultValue={localDate(row?.deadline_at ?? Date.now() + 604800000)} />
    </label>
    <label className="field">Grading
      <select name="mode" defaultValue={row?.mode ?? 'AUTO'}>
        <option value="AUTO">AUTO</option><option value="MANUAL">MANUAL</option>
      </select>
    </label>
  </div>
}

function schedule(fields: Element) {
  const mode = fields.querySelector('select')!.value === 'AUTO' ? 'AUTO' : 'MANUAL'
  return { deadline_at: utc(fields.querySelector<HTMLInputElement>('[name=deadline]')!.value), mode } as const
}

export default function DeliveryWorkspace({ owner }: { owner: string }) {
  const revision = useMockStore()
  const now = useScheduleClock()
  const [params] = useSearchParams()
  const [assignment, setAssignment] = useState(params.get('assignment') ?? '')
  const [selected, setSelected] = useState<string[]>([])
  const [editing, setEditing] = useState<Scheduled>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (!revision) return <p role="status">Loading schedule...</p>
  let data: ReturnType<typeof readSchedule>
  try { data = readSchedule() } catch { return <p role="alert">Cannot read the schedule in this browser.</p> }
  if (revision < 0) return <p role="alert">Cannot load browser storage.</p>
  const rooms = data.rooms.filter(r => r.owner === owner)
  const items = data.items.filter(i => !i.owner || i.owner === owner)
  const current = assignment || items[0]?.id
  const rows = data.rows.filter(row => rooms.some(r => r.id === row.class_id))
  const pending = (id: string) => !rows.some(row => row.class_id === id && row.revision_id === current)

  const chosen = selected.filter(id => pending(id) && rooms.some(room => room.id === id))

  async function save(form: HTMLFormElement, edit?: Scheduled) {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const plans = Array.from(form.querySelectorAll<HTMLElement>('[data-room]')).map(el => ({
        class_id: el.dataset.room!, revision_id: current, ...schedule(el),
        opens_at: utc(el.querySelector<HTMLInputElement>('[name=opens]')!.value),
      }))
      const patch = edit && { ...schedule(form), id: edit.id, revision: edit.revision }
      await withStoreLock(() => {
        const context = { ...readSchedule(), owner }
        if (patch) {
          const next = reschedule(context, patch, Date.now())
          localStorage.setItem(scheduleKey, JSON.stringify(next))
          setEditing(undefined)
          setNotice('Schedule updated.')
        } else {
          const result = assign(context, plans, Date.now())
          const count = plans.length - result.errors.length
          if (count) {
            localStorage.setItem(scheduleKey, JSON.stringify(result.rows))
            setNotice('Assigned to ' + count + (count === 1 ? ' class.' : ' classes.'))
          }
          setSelected(result.errors.map(e => e.id).filter(pending))
          setError(result.errors.map(e => rooms.find(r => r.id === e.id)?.name + ': ' + e.message).join(' '))
        }
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the schedule.')
    } finally { setBusy(false) }
  }

  return <>
    <PageHeader title="Class deliveries" eyebrow="Mock data"
      description={'Times in ' + Intl.DateTimeFormat().resolvedOptions().timeZone + '. Both modes stop submissions at the deadline.'}
      action={<Link className="button button-secondary" to="/lecturer/classes">Classrooms</Link>} />
    <Panel title="Assign to classes" description="AUTO schedules grading at the deadline. MANUAL waits for the lecturer. This demo does not run grading.">
      {!rooms.length ? <Link className="text-link" to="/lecturer/classes">Create a class first</Link> :
        !items.length ? <Link className="text-link" to="/lecturer/assignments/new">Create an assignment first</Link> :
        <form className="delivery-form" onSubmit={event => { event.preventDefault(); void save(event.currentTarget) }}>
          <label className="field">Assignment
            <select name="assignment" value={current} onChange={e => {
              setAssignment(e.target.value); setSelected([]); setError(''); setNotice('')
            }}>
              {!items.some(i => i.id === current) && <option disabled value={current}>Choose an assignment</option>}
              {items.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
          {rooms.map(room => {
            const enabled = pending(room.id)
            const checked = enabled && selected.includes(room.id)
            return <div className="delivery-room" key={room.id}>
              <label><input type="checkbox" checked={checked} disabled={!enabled}
                onChange={() => {
                  setAssignment(current)
                  setSelected(checked ? selected.filter(id => id !== room.id) : [...selected, room.id])
                  setError(''); setNotice('')
                }} />
                <strong>{room.name}</strong> <span>{room.members.length} enrolled{!enabled && ' · Already assigned'}</span>
              </label>
              {checked && <div data-room={room.id}><Fields /></div>}
            </div>
          })}
          <button className="button button-primary" disabled={busy || !chosen.length}>
            Assign to selected classes ({chosen.length})
          </button>
        </form>}
    </Panel>
    {notice && <p role="status" className="delivery-notice">{notice}</p>}
    {error && <p role="alert" className="field-error">{error}</p>}
    <Panel title={'Delivery schedule (' + rows.length + ')'}>
      {!rows.length && <p>Assigned classes and their deadlines will appear here.</p>}
      {rows.map(row => {
        const state = phase(row, now)
        return <div className="schedule-row" key={row.id}>
          <div className="schedule-summary">
            <div><strong>{rooms.find(r => r.id === row.class_id)?.name} · {items.find(i => i.id === row.revision_id)?.title}</strong>
              <span className="table-subtext">{localDate(row.opens_at).replace('T', ' ')} → {localDate(row.deadline_at).replace('T', ' ')} · {row.mode}</span>
            </div>
            <StatusBadge tone={state === 'Open' ? 'positive' : state === 'Scheduled' ? 'info' : 'neutral'}>{state}</StatusBadge>
            <Link className="text-link" to={'/lecturer/gradebook?' + new URLSearchParams({
              room: row.class_id, assignment: row.revision_id,
            })}>Gradebook</Link>
            {state !== 'Closed' && editing?.id !== row.id && <button type="button" className="text-link"
              onClick={() => { setEditing(row); setNotice(''); setError('') }}>Edit schedule</button>}
          </div>
          {editing?.id === row.id && <form onSubmit={e => { e.preventDefault(); void save(e.currentTarget, editing) }}>
            <Fields row={editing} />
            <button className="button button-primary" disabled={busy || state === 'Closed'}>Save changes</button>
            <button type="button" className="text-link" onClick={() => { setEditing(undefined); setError('') }}>Cancel</button>
          </form>}
        </div>
      })}
    </Panel>
  </>
}
