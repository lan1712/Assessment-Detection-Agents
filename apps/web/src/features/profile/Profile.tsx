import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { useLanguage } from '../../i18n/LanguageProvider.tsx'
import { useTimeZone } from '../../i18n/TimeZoneProvider.tsx'
import type { AuthUser } from '../auth/auth.types.ts'
import { CoverArt, Icon } from './ProfileArt.tsx'
import { TimeZonePicker } from './TimeZonePicker.tsx'
import './profile.css'

type Actions = { logout: () => void; busy: boolean; error?: string | null }
type Account = { user: AuthUser; photo?: string; open: (button: HTMLButtonElement) => void }
const ProfileContext = createContext<Account | null>(null)

// Mounted per authenticated account. Only the current tab holds the photo preview.
export function ProfileProvider({ user, children, ...actions }: Actions & { user: AuthUser; children: ReactNode }) {
  const { key } = useLocation()
  const [trigger, setTrigger] = useState<{ button: HTMLButtonElement; key: string }>()
  const [photo, setPhoto] = useState<string>()
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo) }, [photo])
  if (trigger && trigger.key !== key) setTrigger(undefined)

  function open(button: HTMLButtonElement) {
    const drawer = button.closest('dialog')
    drawer?.close()
    const menu = document.querySelector<HTMLButtonElement>('.menu-trigger')
    setTrigger({ button: drawer && menu ? menu : button, key })
  }

  return <ProfileContext.Provider value={{ user, photo, open }}>
    {children}
    {trigger && trigger.key === key && <ProfileDialog {...actions} trigger={trigger.button}
      setPhoto={setPhoto} close={() => setTrigger(undefined)} />}
  </ProfileContext.Provider>
}

function Avatar() {
  const { user, photo } = useContext(ProfileContext)!
  const words = user.displayName.trim().split(/\s+/)
  const initials = [words[0], words.length > 1 ? words.at(-1) : ''].map(word => Array.from(word || '')[0]).join('')
  return <span className="pf-badge" aria-hidden="true">
    {photo ? <img src={photo} alt="" /> : initials.toUpperCase()}
  </span>
}

export function ProfileTrigger({ compact = false }: { compact?: boolean }) {
  const { ui } = useLanguage()
  const { user, open } = useContext(ProfileContext)!
  const label = ui('Profile')
  const button = <button type="button" className={compact ? 'pf-trigger' : 'pf-person'}
    aria-label={label + ' · ' + user.displayName} title={label} aria-haspopup="dialog"
    onClick={event => open(event.currentTarget)}>
    <Avatar />
    {!compact && <>
      <span className="pf-name"><strong>{user.displayName}</strong><small>{label}</small></span>
      <Icon name="next" />
    </>}
  </button>
  return compact ? button : <div className="pf-account">{button}</div>
}

type Notify = (message: string) => void

function ProfilePhoto({ setPhoto, notify }: { setPhoto: (url?: string) => void; notify: Notify }) {
  const { ui } = useLanguage()
  const { photo } = useContext(ProfileContext)!
  const input = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLButtonElement>(null)
  const request = useRef(0)
  useEffect(() => () => { request.current++ }, [])

  async function preview(file: File) {
    const id = ++request.current
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      notify('Choose a JPG, PNG or WebP image.')
      return
    }
    const url = URL.createObjectURL(file)
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      if (id !== request.current) { URL.revokeObjectURL(url); return }
      notify('')
      setPhoto(url)
    } catch {
      URL.revokeObjectURL(url)
      if (id === request.current) notify('This image could not be opened.')
    }
  }

  return <div className="pf-picture">
    <button type="button" className="pf-camera" ref={camera} title={ui('Local preview only.')}
      aria-label={ui('Change profile photo')} aria-describedby="photoHint" onClick={() => input.current?.click()}>
      <Avatar /><span className="pf-lens"><Icon name="camera" size={16} /></span>
    </button>
    {photo && <button type="button" className="pf-clear" aria-label={ui('Remove profile photo')}
      title={ui('Remove profile photo')} onClick={() => {
        request.current++
        setPhoto(undefined)
        notify('')
        camera.current?.focus()
      }}><Icon name="close" size={14} /></button>}
    <input hidden type="file" accept="image/jpeg,image/png,image/webp" ref={input} onChange={event => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      if (file) void preview(file)
    }} />
    <span className="sr-only" id="photoHint">{ui('Local preview only.')}</span>
  </div>
}

function StudentCode({ code, notify, copied }: { code?: string; notify: Notify; copied: boolean }) {
  const { ui } = useLanguage()
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      notify('Student ID copied.')
    } catch { notify('Select the student ID and copy it manually.') }
  }
  return <div>
    <dt>{ui('Student ID')}</dt>
    <dd className="pf-id">
      <Icon name="id" size={19} /><span>{code || ui('Not provided')}</span>
      {code && <button className="pf-copy" type="button" title={ui('Copy student ID')}
        aria-label={ui('Copy student ID')} onClick={() => void copy(code)}>
        <Icon name={copied ? 'copied' : 'copy'} size={17} />
      </button>}
    </dd>
  </div>
}

function Preferences() {
  const { language, setLanguage, t } = useLanguage()
  return <>
    <div className="pf-pref">
      <dt><label htmlFor="pfLang">{t('language')}</label></dt>
      <dd>
        <Icon name="globe" />
        <select id="pfLang" value={language} onChange={event => setLanguage(event.target.value === 'vi' ? 'vi' : 'en')}>
          <option lang="en" value="en">English</option>
          <option lang="vi" value="vi">Tiếng Việt</option>
        </select>
        <Icon name="down" size={17} />
      </dd>
    </div>
    <TimeZonePicker />
  </>
}

function PreferenceStatus() {
  const { ui, languageSaved } = useLanguage()
  const { zoneSaved } = useTimeZone()
  return <p className="pf-saving" role="status">
    {languageSaved && zoneSaved
      ? <><Icon name="copied" size={16} />{ui('Language and time zone are saved on this device.')}</>
      : ui('Storage unavailable. Changes may be lost on reload.')}
  </p>
}

function ProfileDialog({ trigger, setPhoto, close, logout, busy, error }: Actions & {
  trigger: HTMLButtonElement; setPhoto: (url?: string) => void; close: () => void
}) {
  const { user, photo } = useContext(ProfileContext)!
  const { t, ui } = useLanguage()
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const student = user.role === 'student'
  const [message, notify] = useState('')
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => notify(''), 4000)
    return () => clearTimeout(timer)
  }, [message])
  const editHint = ui('Editing profile details is not available yet.')

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    title.current?.focus({ preventScroll: true })
    return () => {
      element.close()
      if (trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [trigger])

  return <dialog id="profile" className="profile-dialog" ref={dialog} aria-labelledby="pfTitle"
    onCancel={event => { event.preventDefault(); close() }}
    onClick={event => {
      if (event.target !== event.currentTarget) return
      const rect = event.currentTarget.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close()
    }}>
    <header className="pf-cover">
      <CoverArt />
      <div className="pf-top">
        <h2 id="pfTitle" ref={title} tabIndex={-1}>{ui(student ? 'Student profile' : 'Lecturer profile')}</h2>
        <button className="pf-close" type="button" aria-label={ui('Close profile')} onClick={close}><Icon name="close" size={21} /></button>
      </div>
    </header>
    <div className="pf-body">
      <div className="pf-summary">
        <ProfilePhoto setPhoto={setPhoto} notify={notify} />
        <div className="pf-info">
          <h3>{user.displayName}</h3>
          {photo && <small role="status">{ui('Preview only. Cleared on reload or logout.')}</small>}
        </div>
        <button type="button" className="pf-edit" title={editHint} aria-describedby="pfEditHint" disabled>
          <Icon name="edit" size={16} />{ui('Edit')}
        </button>
        <span className="sr-only" id="pfEditHint">{editHint}</span>
      </div>
      <dl className="pf-details">
        <div><dt>{ui('Username')}</dt><dd><Icon name="at" /><span>{user.username}</span></dd></div>
        <div className="pf-role-field">
          <dt>{ui('Role')}</dt>
          <dd><Icon name={student ? 'cap' : 'lect'} /><span>{ui(student ? 'Student' : 'Lecturer')}</span></dd>
        </div>
        {student && <StudentCode code={user.studentCode} notify={notify} copied={message === 'Student ID copied.'} />}
        <div className={student ? '' : 'wide'}>
          <dt>Email</dt><dd><Icon name="mail" /><span>{user.email || ui('Not provided')}</span></dd>
        </div>
        <Preferences />
      </dl>
      <PreferenceStatus />
      {error && <p role="alert">{ui(error)}</p>}
      <footer className="pf-foot">
        <button type="button" className="pf-password" onClick={() => notify('Changing your password is not available yet.')}>
          <Icon name="lock" size={17} />{ui('Change password')}
        </button>
        <button type="button" className="pf-logout" disabled={busy} onClick={logout}>
          <Icon name="logout" size={17} />{t('logout')}
        </button>
      </footer>
      <p className="pf-feedback" role="status">{message && ui(message)}</p>
    </div>
  </dialog>
}
