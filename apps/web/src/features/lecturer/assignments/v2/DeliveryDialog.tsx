import { useTimeZone } from '../../../../i18n/TimeZoneProvider.tsx'
import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import type { V2Client } from '../../../../app/workspace.ts'
import { ApiError } from '../../../../shared/api/errors.ts'
import type { Classroom, Delivery, Schedule } from '../../../../shared/api/v2/types.ts'
import { formatDateTime } from '../../../../shared/display.ts'
import { ClassModal } from '../../../classes/ClassModal.tsx'
import { localDeadline } from '../../gradebook/grading.ts'
import { InputError, schedule } from './model.ts'
import { useAction, useList } from './requests.ts'

type Props = {
  api: V2Client
  room: Classroom
  revision: string
  title: string
  repeat: boolean
  back?: () => void
  close: () => void
  check: () => void
  unconfirmed: (message: string) => void
  saved: (delivery: Delivery) => void
}

function localTime(offset: number, zone: string) {
  return localDeadline(new Date(Date.now() + offset).toISOString(), zone).slice(0, 16)
}

function deliveryError(cause: unknown) {
  if (cause instanceof ApiError) {
    if (cause.code === 'NO_RECIPIENTS') return 'There are no recipients. Add students to this class before assigning.'
    if (cause.status === 422) return 'Check that the class still has students, the assignment is approved and the deadline is valid.'
    if (cause.status === 403) return 'You do not have permission to assign to this class.'
    if (cause.code === 'SESSION_RENEWED') return 'Your session changed. Check current deliveries before assigning again.'
    if (cause.status === 400) return 'Check the class, assignment and dates before trying again.'
  }
  return 'Could not confirm the delivery. Check existing deliveries before assigning again.'
}

export function DeliveryDialog({ api, room, revision, title, repeat, back, close, check, unconfirmed, saved }: Props) {
  const { ui, language } = useLanguage()
  const read = useCallback(async (signal: AbortSignal) => (await api.listMembers(room.id, signal)).length, [api, room.id])
  const { value: count, error, reload } = useList(read)
  const action = useAction()
  const { zone: selectedZone } = useTimeZone()
  const [zone] = useState(selectedZone)
  const [start, setStart] = useState(() => localTime(0, zone))
  const [end, setEnd] = useState(() => localTime(7 * 86400000, zone))
  const [mode, setMode] = useState<Schedule['mode']>('MANUAL')
  const [review, setReview] = useState<ReturnType<typeof schedule>>()
  const [invalid, setInvalid] = useState('')
  const [failure, setFailure] = useState('')
  const classroom = '/lecturer/classes?class=' + room.id

  useEffect(() => api.onMembersChange(room.id, () => {
    setReview(undefined)
    reload()
  }), [api, room.id, reload])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!count || action.busy || failure) return
    let times
    try {
      times = schedule(start, end, Date.now(), zone)
    } catch (cause) {
      setReview(undefined)
      setInvalid(cause instanceof InputError ? cause.message : 'Check the opening time and deadline.')
      return
    }
    setInvalid('')
    if (!review) {
      setReview(times)
      return
    }
    const body = { class_id: room.id, revision_id: revision, mode, ...times }
    void action.run(async () => {
      try {
        const delivery = await api.createDelivery(body, crypto.randomUUID())
        saved(delivery)
      } catch (cause) {
        const message = deliveryError(cause)
        if (cause instanceof ApiError && cause.code === 'INVALID_RESPONSE') unconfirmed(message)
        else setFailure(message)
      }
    })
  }

  const heading = failure ? 'Check delivery' : error ? 'Recipients unavailable'
    : count === undefined ? 'Checking recipients' : count === 0 ? 'No recipients'
    : review ? 'Review delivery' : 'Assign to class'
  return <ClassModal title={ui(heading)} busy={action.busy} close={failure ? () => check() : close}>
    {failure ? <div className="delivery-feedback">
      <p role="alert">{ui(failure)}</p>
      <div className="class-dialog-actions">
        <Link className="text-link" to={classroom}>{ui('View students')}</Link>
        <button type="button" data-initial className="button button-primary" onClick={() => check()}>{ui('Check deliveries')}</button>
      </div>
    </div> : error ? <div className="delivery-feedback">
      <p role="alert">{ui('Could not check recipients.')} {ui(error)}</p>
      <button type="button" data-initial className="button button-secondary" onClick={reload}>{ui('Retry')}</button>
    </div> : count === undefined ? <p role="status">{ui('Checking class members…')}</p>
    : count === 0 ? <div className="delivery-feedback">
      <p className="class-info">{ui('Add students to')} <strong>{room.name}</strong> {ui('before assigning work.')}</p>
      <Link data-initial className="button button-primary" to={classroom}>{ui('Open classrooms')}</Link>
    </div> :
    <form onSubmit={submit} noValidate aria-busy={action.busy}>
      {back && <div className="delivery-step">{ui('Step')} {review ? 3 : 2}/3</div>}
      <div className="class-info delivery-summary">
        <strong>{room.name} · ID {room.id.slice(-6)}</strong>
        <span>{title} · {revision.slice(-6)}</span>
        <span>{count} {ui(count === 1 ? 'student' : 'students')} {ui('at last check')}</span>
      </div>
      {repeat && <p className="class-info warning">{ui('This revision was already assigned to this class. Confirming creates another delivery.')}</p>}
      {review ? <>
        <dl className="delivery-dates">
          <dt>{ui('Opens')}</dt><dd>{formatDateTime(review.opens_at, false, zone)}</dd>
          <dt>{ui('Deadline')}</dt><dd>{formatDateTime(review.deadline_at, false, zone)}</dd>
          <dt>{ui('Time zone')}</dt><dd>{zone}</dd>
          <dt>{language === 'vi' ? ui('Grading mode') : 'Grading'}</dt><dd>{mode === 'AUTO' ? ui('Automatic at deadline') : ui('Manual')}</dd>
        </dl>
        <p>{ui('Only students in the class when you confirm will receive this assignment. Students who join later will not receive it.')}</p>
      </> : <>
        <label className="field">{ui('Opens')}
          <input type="datetime-local" required value={start} onChange={e => { setInvalid(''); setStart(e.target.value) }} />
        </label>
        <label className="field">{ui('Deadline')}
          <input type="datetime-local" required value={end} aria-invalid={!!invalid}
            aria-describedby={invalid ? 'delivery-date-error' : undefined}
            onChange={e => { setInvalid(''); setEnd(e.target.value) }} />
        </label>
        {invalid && <p id="delivery-date-error" role="alert">{ui(invalid)}</p>}
        <label className="field">{ui('Grading mode')}
          <select aria-label={ui('Grading mode')} value={mode} onChange={e => setMode(e.target.value === 'AUTO' ? 'AUTO' : 'MANUAL')}>
            <option value="MANUAL">{ui('Manual · start grading yourself')}</option>
            <option value="AUTO">{ui('Automatic · start at deadline')}</option>
          </select>
        </label>
        <p>{ui('Time zone')} · {zone}</p>
      </>}
      <div className="class-dialog-actions">
        <button type="button" data-initial={review ? true : undefined} className="button button-secondary" disabled={action.busy}
          onClick={review ? () => setReview(undefined) : back ?? close}>{review ? ui('Edit') : back ? ui('Back') : ui('Cancel')}</button>
        <button key={review ? 'confirm' : 'review'} type="submit" className="button button-primary"
          onClick={event => { if (review && event.detail > 1) event.preventDefault() }} disabled={action.busy}>
          {action.busy ? ui('Assigning…') : review ? ui('Confirm delivery') : ui('Review')}
        </button>
      </div>
    </form>}
  </ClassModal>
}
