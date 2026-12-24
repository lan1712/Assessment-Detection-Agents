import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import type { V2Client } from '../../../../app/workspace.ts'
import type { Classroom, Schedule } from '../../../../shared/api/v2/types.ts'
import { Panel } from '../../../../shared/components/Panel.tsx'
import { formatDateTime } from '../../../../shared/display.ts'
import { useAction, useList } from './requests.ts'
import { schedule } from './model.ts'

type Props = { api: V2Client; revision: string }

export function DeliveryForm({ api, revision }: Props) {
  const { value, error, reload } = useList(api.listClasses)
  const action = useAction()
  const [id, select] = useState('')
  const room = value?.find(c => c.id === id)
  return <Panel title="Assign to class" description="Only current class members will receive this assignment. Dates use your local time."
    action={<Link className="text-link" to="/lecturer/classes">Manage classes</Link>}>
    {error ? <p role="alert">{error} <button className="text-link" onClick={reload}>Refresh classes</button></p>
      : !value ? <p role="status">Loading classes…</p>
      : !value.length ? <p>Create a class and add students first.</p>
      : <label className="field">Class<select aria-label="Class" disabled={action.busy} value={id} onChange={e => { action.clear(); select(e.target.value) }}>
          <option value="">Select a class</option>
          {value.map(c => <option key={c.id} value={c.id}>{c.name} · {c.id.slice(-6)}</option>)}
        </select></label>}
    {room && <ScheduleForm key={id} action={action} room={room} api={api} revision={revision} />}
  </Panel>
}

function localTime(offset: number) {
  const date = new Date(Date.now() + offset)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function ScheduleForm({ api, room, revision, action }: Props & { room: Classroom; action: ReturnType<typeof useAction> }) {
  const read = useCallback((signal: AbortSignal) => api.listDeliveries(room.id, signal), [api, room.id])
  const { value, error, reload } = useList(read)
  const [saved, setSaved] = useState(false)
  const existing = value?.filter(d => d.revision_id === revision)
  return <>
    {error ? <p role="alert">{error}</p> : !existing ? <p role="status">Loading deliveries…</p>
      : existing.map(d => <p key={d.id}>{d.status} · {d.mode} · Due {formatDateTime(d.deadline_at)}{' '}
          <Link className="text-link" to={'/lecturer/gradebook?class=' + room.id + '&delivery=' + d.id}>Open gradebook</Link></p>)}
    <button type="button" disabled={action.busy} className="text-link" onClick={reload}>Refresh deliveries</button>
    {saved ? <p role="status">Assigned to {room.name}.</p> :
      <NewDelivery api={api} room={room} revision={revision} action={action} disabled={!value}
        repeat={!!existing?.length} onSaved={() => { setSaved(true); reload() }} />}
  </>
}

export function NewDelivery({ api, room, revision, action, disabled, repeat, onSaved }: Props & {
  room: Classroom; action: ReturnType<typeof useAction>; disabled?: boolean; repeat: boolean; onSaved: () => void
}) {
  const [start, setStart] = useState(() => localTime(0))
  const [end, setEnd] = useState(() => localTime(7 * 86400000))
  const [mode, setMode] = useState<Schedule['mode']>('MANUAL')
  return <form onSubmit={e => {
    e.preventDefault()
    void action.run(async () => {
      const times = schedule(start, end)
      if (!window.confirm('Assign to ' + room.name + ' with deadline ' + formatDateTime(times.deadline_at) + '?')) return
      await api.createDelivery({ class_id: room.id, revision_id: revision, mode, ...times }, crypto.randomUUID())
      onSaved()
    })
  }}>
    <fieldset className="v2-author" disabled={action.busy || disabled}>
      <div className="v2-options">
        <label className="field">Opens<input required type="datetime-local" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label className="field">Deadline<input required type="datetime-local" value={end} onChange={e => setEnd(e.target.value)} /></label>
      </div>
      <label className="field">Grading mode<select aria-label="Grading mode" value={mode} onChange={e => setMode(e.target.value === 'AUTO' ? 'AUTO' : 'MANUAL')}>
        <option value="MANUAL">Manual · lecturer starts grading</option>
        <option value="AUTO">Automatic · start at deadline</option>
      </select></label>
      {action.error && <p role="alert" className="field-error">{action.error}</p>}
      <button className="button button-primary">{repeat ? 'Assign again' : 'Assign to class'}</button>
    </fieldset>
  </form>
}
