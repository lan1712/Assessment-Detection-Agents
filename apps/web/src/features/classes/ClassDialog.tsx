import { useLanguage } from '../../i18n/LanguageProvider.tsx'
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router'
import type { V2Client } from '../../app/workspace.ts'
import type { Classroom, Member } from '../../shared/api/v2/types.ts'
import { className, classroomError, studentCodes } from './classroom.ts'
import { ClassIcon, type DirectoryRoom } from './ClassDirectory.tsx'

type DialogAction = 'create' | 'options' | 'rename' | 'add' | 'invite' | 'remove' | 'code'
export type ClassAction = { kind: 'create' } | { kind: 'options' | 'add' | 'invite'; room: DirectoryRoom }
  | { kind: 'remove'; room: DirectoryRoom; member: Member }

type Props = {
  api: V2Client
  action: ClassAction
  close: () => void
  refresh: () => void
  done: (message: string, saved?: Classroom) => void
}

const titles = {
  create: 'Create class', rename: 'Rename class', add: 'Add students',
  invite: 'Generate class code?', code: 'Class code', remove: 'Remove student?',
}
const submitLabels = {
  create: 'Create class', rename: 'Save changes', add: 'Add students', invite: 'Generate code', remove: 'Remove student',
}

export function ClassDialog({ api, action, close, refresh, done }: Props) {
  const { ui } = useLanguage()
  const { key } = useLocation()
  const openedAt = useRef(key)
  const dialog = useRef<HTMLDialogElement>(null)
  const locked = useRef(false)
  const [mode, show] = useState<DialogAction>(action.kind)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [name, setName] = useState(action.kind === 'options' ? action.room.name : '')
  const [codes, setCodes] = useState('')
  const [invite, setInvite] = useState('')
  const [copy, setCopy] = useState('')
  const room = action.kind === 'create' ? undefined : action.room
  const title = mode === 'options' ? room?.label : ui(titles[mode])
  const rename = mode === 'rename'

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  useLayoutEffect(() => {
    const element = dialog.current!
    element.scrollTop = 0
    element.querySelector<HTMLElement>('input,textarea,[data-first]')?.focus()
  }, [mode])

  // React Router can reuse the directory across history entries, even at the same URL.
  useLayoutEffect(() => {
    if (key !== openedAt.current) close()
  }, [key, close])

  function finish(message: string, saved?: Classroom) {
    // The API has already notified its subscribers. Only this open dialog owns
    // the toast, selection and navigation associated with the write.
    if (dialog.current?.open) done(message, saved)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (locked.current) return
    locked.current = true
    setPending(true)
    setError('')
    try {
      if (mode === 'create') {
        const created = await api.createClass({ name: className(name) }, crypto.randomUUID())
        finish('Class created.', created)
      } else if (room && rename) {
        const updated = await api.editClass(room.id, { name: className(name) })
        finish('Class renamed.', updated)
      } else if (room && mode === 'invite') {
        const result = await api.issueJoinCode(room.id, crypto.randomUUID())
        setInvite(result.join_code)
        show('code')
      } else if (room && mode === 'add') {
        await api.editMembers(room.id, { action: 'ADD', student_codes: studentCodes(codes) }, crypto.randomUUID())
        finish('Class membership updated.')
      } else if (mode === 'remove' && action.kind === 'remove') {
        await api.editMembers(action.room.id, { action: 'REMOVE', student_codes: [action.member.student_code] }, crypto.randomUUID())
        finish('Student removed from this class.')
      }
    } catch (cause) {
      setError(classroomError(cause, mode === 'invite' ? 'invite' : 'write'))
    } finally {
      locked.current = false
      setPending(false)
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(invite)
      setCopy('Copied')
    } catch {
      dialog.current?.querySelector('input')?.select()
      setCopy('Select the code and copy it manually.')
    }
  }

  return <dialog className="class-dialog" ref={dialog} aria-labelledby="class-dialog-title"
    onCancel={event => { event.preventDefault(); if (!locked.current) close() }}>
    <form onSubmit={submit} noValidate aria-busy={pending}>
      <header><h2 id="class-dialog-title">{title}</h2>
        <button className="directory-icon" type="button" aria-label={ui('Close')} onClick={close} disabled={pending}><ClassIcon name="close" /></button>
      </header>
      {mode === 'options' && room && <div className="class-options">
        <Link data-first to={'/lecturer/deliveries?class=' + room.id}>{ui('Class deliveries')}<ClassIcon name="right" /></Link>
        <Link to={'/lecturer/gradebook?class=' + room.id}>{ui('Gradebook')}<ClassIcon name="right" /></Link>
        <button type="button" onClick={() => show('rename')}>{ui('Rename class')}<ClassIcon name="right" /></button>
        <button type="button" onClick={() => { close(); refresh() }}>{ui('Refresh roster')}<ClassIcon name="refresh" /></button>
        <button type="button" disabled className="delete-class">
          <span>{ui('Delete class')}<small>{ui('Class deletion is not available yet.')}</small></span>
          <ClassIcon name="trash" />
        </button>
      </div>}
      {(mode === 'create' || rename) && <>
        <label className="field">{ui('Class name')}
          <input required value={name} autoComplete="off" placeholder={ui('e.g. Algorithms 01')} disabled={pending}
            aria-invalid={!!error || name.trim().length > 160} aria-describedby="class-hint class-error"
            onChange={e => { setName(e.target.value); setError('') }} />
        </label>
        <p id="class-hint">{ui('Up to 160 characters.')}</p>
      </>}
      {mode === 'add' && <>
        <strong>{room?.label}</strong>
        <label className="field">{ui('Student codes')}
          <textarea autoComplete="off" required rows={4} value={codes} placeholder="SV101, SV102"
            aria-invalid={!!error} aria-describedby="class-hint class-error" disabled={pending}
            onChange={e => { setCodes(e.target.value); setError('') }} />
        </label>
        <p id="class-hint">{ui('Enter up to 40 different codes, up to 40 characters each. Separate them with commas, semicolons, spaces or new lines.')}</p>
        <p className="class-info">{ui('Joining a class does not add past assignments.')}</p>
      </>}
      {mode === 'invite' && <p className="class-info warning">{ui('A new code for')} <strong>{room?.label}</strong> {ui('replaces the previous code immediately. It expires in 24 hours.')}</p>}
      {mode === 'code' && <>
        <label className="field">{room?.label}<input aria-label={ui('Class code')} readOnly value={invite} onFocus={e => e.target.select()} /></label>
        <p>{ui('Valid for 24 hours. Copy this code before closing.')}</p>
        <div className="class-dialog-actions"><span role="status">{ui(copy)}</span>
          <button type="button" className="button button-primary" onClick={copyCode}>{ui('Copy code')}</button></div>
      </>}
      {action.kind === 'remove' && <>
        <p className="class-info"><strong>{action.member.display_name}</strong> · {action.member.student_code}<br />{action.room.label}</p>
        <p>{ui('Removing this student will not change existing deliveries.')}</p>
      </>}
      <p id="class-error" role="alert">{ui(error)}</p>
      {mode !== 'options' && mode !== 'code' && <div className="class-dialog-actions">
        <button data-first type="button" className="button button-secondary" onClick={close} disabled={pending}>{ui('Cancel')}</button>
        <button type="submit" className={'button ' + (mode === 'remove' ? 'class-danger' : 'button-primary')}
          disabled={pending || (rename && name.trim() === room?.name)}>{pending ? ui('Saving…') : ui(submitLabels[mode])}</button>
      </div>}
    </form>
  </dialog>
}
