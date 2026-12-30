import { useLanguage } from '../../i18n/LanguageProvider.tsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { usePhoneLayout } from '../../shared/usePhoneLayout.ts'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import type { UserRole } from '../../app/navigation.ts'
import type { V2Client } from '../../app/workspace.ts'
import type { Classroom } from '../../shared/api/v2/types.ts'
import { PageHeader } from '../../shared/components/PageHeader.tsx'
import { Panel } from '../../shared/components/Panel.tsx'
import { AssignmentSearch, pageOf } from '../../shared/assignmentSearch.tsx'
import { PagedResults } from '../../shared/components/PagedResults.tsx'
import { ClassIcon, ClassLabel, DirectoryMessage, useDirectory } from './ClassDirectory.tsx'
import { ClassDialog } from './ClassDialog.tsx'
import { ClassRoster } from './ClassRoster.tsx'
import { classroomError } from './classroom.ts'
import '../../mocks/classes.css'

type Props = { api: V2Client; role: UserRole }

function JoinClass({ api }: Pick<Props, 'api'>) {
  const { ui } = useLanguage()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const lock = useRef(false)

  useLayoutEffect(() => {
    if (error) field.current?.focus()
  }, [error])

  async function join() {
    if (lock.current || !code.trim()) return
    lock.current = true
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const room = await api.joinClass({ join_code: code.trim() }, crypto.randomUUID())
      setCode('')
      setMessage('You joined ' + room.name + '.')
    } catch (cause) {
      setError(classroomError(cause, 'join'))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return <>
    <PageHeader eyebrow={ui('Student workspace')} title={ui('Join class')}
      description={ui('Use the latest code from your lecturer. Joining a class does not add past assignments.')} />
    <Panel title={ui('Class invitation')} className="v2-join">
      <form className="class-form" aria-busy={busy} onSubmit={event => { event.preventDefault(); void join() }}>
        <label className="field">{ui('Class code')}
          <input ref={field} required autoComplete="off" spellCheck={false} disabled={busy} value={code}
            aria-invalid={!!error} aria-describedby={error ? 'join-error' : undefined}
            placeholder={ui('Paste the code from your lecturer')} onChange={e => {
              setError('')
              setMessage('')
              setCode(e.target.value)
            }} />
        </label>
        {error && <p id="join-error" role="alert" className="field-error">{ui(error)}</p>}
        <button className="button button-primary" disabled={busy || !code.trim()}>{busy ? ui('Joining…') : ui('Join class')}</button>
        {message && <p role="status" className="class-notice">{ui(message)}</p>}
        <Link className="text-link" to="/student/assignments">{ui('View my assignments')}</Link>
      </form>
    </Panel>
  </>
}

function LecturerClasses({ api }: Pick<Props, 'api'>) {
  const { ui } = useLanguage()
  const location = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const phoneLayout = usePhoneLayout()
  const [search, setSearch] = useState<string>(() => typeof location.state?.classFilter === 'string' ? location.state.classFilter : '')
  const [rooms, setRooms] = useState<Classroom[]>()
  const [page, setPage] = useState<number>()
  const [last, setLast] = useState(() => params.get('class'))
  const [attempt, refresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [notice, setNotice] = useState('')
  const list = useRef<HTMLElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const listScroll = useRef(0)
  const focusedControl = useRef<Element | null>(null)
  const { index, matches } = useDirectory(rooms, search)
  const selected = params.get('class')
  // Only preselect on initial desktop entry. Filtering must never start a roster read.
  const activeId = selected ?? last ?? (phoneLayout ? undefined : matches[0]?.id)
  const active = index.find(room => room.id === activeId)
  const selectedPage = 1 + Math.floor(Math.max(0, matches.findIndex(room => room.id === activeId)) / 10)
  const result = pageOf(matches, page ?? selectedPage, 10)
  const visible = !!active && result.items.includes(active)
  const detail = phoneLayout && selected !== null && visible
  const wasDetail = useRef(false)

  useEffect(() => {
    // Neither a validated save nor a readback should select a different roster.
    function preserveSelection() {
      focusedControl.current = list.current?.querySelector(':focus') ?? null
      if (selected === null && !phoneLayout) setLast(current => current ?? activeId ?? '')
    }
    const stopRecheck = api.onClassesChange(() => {
      preserveSelection()
      refresh(n => n + 1)
    }, 'unconfirmed')
    const stopSaved = api.onClassSaved(updated => {
      preserveSelection()
      setRooms(list => {
        if (!list) return list
        return list.some(r => r.id === updated.id)
          ? list.map(r => r.id === updated.id ? updated : r)
          : [updated, ...list]
      })
    })
    return () => { stopRecheck(); stopSaved() }
  }, [api, selected, activeId, phoneLayout])
  useLayoutEffect(() => {
    // A late save can remove a filtered row or the empty-state button.
    const previous = focusedControl.current
    focusedControl.current = null
    if (previous && !previous.isConnected && document.activeElement === document.body && !list.current?.hidden)
      list.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus({ preventScroll: true })
  }, [rooms])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setError('')
    void api.listClasses(signal).then(next => {
      if (!signal.aborted) setRooms(next)
    }).catch(cause => {
      if (signal.aborted) return
      setRooms(undefined)
      setError(classroomError(cause, 'read'))
    }).finally(() => { if (!signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [api, attempt])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3200)
    return () => window.clearTimeout(timer)
  }, [notice])
  useLayoutEffect(() => {
    if (detail) back.current?.focus({ preventScroll: true })
    else if (wasDetail.current) {
      const scroll = list.current?.querySelector('.paged-results')
      if (scroll) scroll.scrollTop = listScroll.current
      list.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({ preventScroll: true })
    }
    wasDetail.current = detail
  }, [detail])

  // A response may arrive after navigation. Recheck data without restoring old UI state.
  function recheckClasses() { refresh(n => n + 1) }
  function reload() {
    if (active) setLast(active.id)
    setLoading(true)
    setPage(undefined)
    recheckClasses()
  }
  function filter(value: string) {
    setLast(active?.id ?? '')
    setSearch(value)
    setPage(value ? 1 : undefined)
    const scroll = list.current?.querySelector('.paged-results')
    if (scroll) scroll.scrollTop = 0
  }
  function pick(id: string, classFilter = search) {
    const fromList = phoneLayout && selected === null
    if (!detail) listScroll.current = list.current?.querySelector('.paged-results')?.scrollTop ?? 0
    setLast(id)
    setPage(undefined)
    navigate({ search: '?class=' + encodeURIComponent(id) }, {
      replace: !fromList, state: { classFilter, fromList: fromList || (detail && location.state?.fromList) },
    })
  }
  function done(message: string, saved?: Classroom) {
    setNotice(message)
    if (!saved) return
    setCreating(false)
    setSearch('')
    pick(saved.id, '')
  }

  const missing = !!rooms && (selected !== null || !!last) && !active
  return <div className="class-workspace">
    <PageHeader title={ui('Classrooms')}
      description={ui('Manage students and invite them before assigning work.')}
      action={detail ? <button type="button" ref={back} className="button button-secondary" onClick={() => {
        if (location.state?.fromList) navigate(-1)
        else navigate('/lecturer/classes', { replace: true })
      }}><ClassIcon name="back" />{ui('All classes')}</button> :
        <button type="button" className="button button-primary" disabled={!rooms || loading} onClick={() => setCreating(true)}>
          <ClassIcon name="add" />{ui('Create class')}
        </button>} />
    <div className="directory-layout">
      <section className="panel directory-classes" ref={list} hidden={detail} aria-busy={loading}>
        <div className="panel-heading">
          <h2>{ui('Your classes')}{rooms && <span className="class-count"> {matches.length}</span>}</h2>
          <button type="button" aria-label={ui('Refresh classes')} title={ui('Refresh classes')} className="directory-icon"
            disabled={loading} onClick={reload}><ClassIcon name="refresh" /></button>
        </div>
        {missing && <p className="directory-warning" role="alert">{ui('Class no longer available.')}{!!rooms.length && ' ' + ui('Select a class.')}</p>}
        {error ? <DirectoryMessage error title={ui('Could not load classes')}><p>{ui(error)}</p>
          <button className="button button-secondary" onClick={reload}>{ui('Retry')}</button>
        </DirectoryMessage> : !rooms ? <DirectoryMessage title={ui('Loading classes…')} /> :
        !rooms.length ? <DirectoryMessage title={ui('No classes yet')}><p>{ui('Create a class to add students.')}</p></DirectoryMessage> :
        <>
          <AssignmentSearch label={ui('Search classes')} placeholder={ui('Search classes')} value={search} onChange={filter} />
          {!matches.length ? <DirectoryMessage title={ui('No matching classes')}>
            <button className="text-link" onClick={() => filter('')}>{ui('Clear search')}</button>
          </DirectoryMessage> :
          <PagedResults page={result.page} pages={result.pages} setPage={setPage} compact={{ item: 'class', range: result.range }}>
            <div role="group" aria-label={ui('Class list')}>
              {result.items.map(room => <button key={room.id} type="button" className="directory-row"
                title={room.label} aria-pressed={room.id === activeId} onClick={() => pick(room.id)}>
                <ClassLabel room={room} name={room.label} active={room.id === activeId} />
              </button>)}
            </div>
          </PagedResults>}
        </>}
      </section>
      {(!phoneLayout || detail) && <section className="panel directory-roster" aria-label={ui('Class roster')}>
        {!visible && <DirectoryMessage title={ui('Select a class')}>{ui('Choose a class from the list to view its students.')}</DirectoryMessage>}
        {active && <div className="roster-container" hidden={!visible} inert={loading}>
          <ClassRoster key={active.id} room={active} api={api} done={done} />
        </div>}
      </section>}
    </div>
    {creating && <ClassDialog api={api} action={{ kind: 'create' }} close={() => setCreating(false)} refresh={recheckClasses} done={done} />}
    <div className="class-toast" role="status">{ui(notice)}</div>
  </div>
}

export default function V2Classes({ api, role }: Props) {
  return role === 'lecturer' ? <LecturerClasses api={api} /> : <JoinClass api={api} />
}
