import { useTimeZone } from '../../../../i18n/TimeZoneProvider.tsx'
import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { V2Client } from '../../../../app/workspace.ts'
import type { Classroom } from '../../../../shared/api/v2/types.ts'
import { Panel } from '../../../../shared/components/Panel.tsx'
import { ClassPicker } from '../../../classes/ClassPicker.tsx'
import { useList } from './requests.ts'
import { DeliveryDialog } from './DeliveryDialog.tsx'
import './delivery.css'

type Props = { api: V2Client; revision: string; title: string }

export function DeliveryForm({ api, revision, title }: Props) {
  const { ui } = useLanguage()
  const { value, error, reload } = useList(api.listClasses)
  useEffect(() => api.onClassesChange(reload), [api, reload])
  const [id, select] = useState<string>()
  const room = value?.find(c => c.id === id)
  return <Panel title={ui('Assign to class')} description={ui('Only current class members will receive this assignment.')}
    action={<Link className="text-link" to="/lecturer/classes">{ui('Manage classes')}</Link>}>
    {error ? <p role="alert">{ui(error)} <button className="text-link" onClick={reload}>{ui('Refresh classes')}</button></p>
      : !value ? <p role="status">{ui('Loading classes…')}</p>
      : !value.length ? <p>{ui('Create a class and add students first.')}</p>
      : <ClassPicker rooms={value} current={id} onSelect={select} />}
    {room && <ScheduleForm key={room.id + revision} room={room} api={api} revision={revision} title={title} />}
  </Panel>
}

function ScheduleForm({ api, room, revision, title }: Props & { room: Classroom }) {
  const { formatDateTime } = useTimeZone()
  const { ui } = useLanguage()
  const read = useCallback((signal: AbortSignal) => api.listDeliveries(room.id, signal), [api, room.id])
  const { value, error, reload } = useList(read)
  const [saved, setSaved] = useState(false)
  const [notice, setNotice] = useState('')
  const [open, setOpen] = useState(false)
  useEffect(() => api.onScheduleChange(room.id, () => {
    if (open) {
      setOpen(false)
      setNotice('The schedule changed. Review it before assigning again.')
    }
    reload()
  }, 'both'), [api, room.id, reload, open])
  const existing = value?.filter(d => d.class_id === room.id && d.revision_id === revision)
  return <div className="delivery-feedback">
    {notice && <p role="status">{ui(notice)}</p>}
    {saved && <p role="status">{ui('Assigned to')} {room.name}.</p>}
    {error ? <p role="alert">{ui(error)} <button type="button" className="text-link" onClick={reload}>{ui('Retry')}</button></p>
      : !existing ? <p role="status">{ui('Loading deliveries…')}</p>
      : <>
        {existing.map(d => <p key={d.id}>{ui(d.status)} · {ui(d.mode)} {ui('· Due')} {formatDateTime(d.deadline_at)}{' '}
          <Link className="text-link" to={'/lecturer/gradebook?class=' + room.id + '&delivery=' + d.id}>{ui('Open gradebook')}</Link></p>)}
        <div className="v2-actions">
          {!saved && <button type="button" className="button button-primary" onClick={() => { setNotice(''); setOpen(true) }}>
            {existing.length ? ui('Assign again') : ui('Assign to class')}
          </button>}
          <button type="button" className="text-link" onClick={reload}>{ui('Refresh deliveries')}</button>
        </div>
        {open && <DeliveryDialog api={api} room={room} revision={revision} title={title}
          repeat={existing.length > 0} close={() => setOpen(false)}
          check={() => { setOpen(false); setNotice(''); reload() }}
          unconfirmed={message => { setOpen(false); setNotice(message) }}
          saved={() => { setOpen(false); setNotice(''); setSaved(true) }} />}
      </>}
  </div>
}
