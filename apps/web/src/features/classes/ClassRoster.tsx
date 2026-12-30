import { useLanguage } from '../../i18n/LanguageProvider.tsx'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { V2Client } from '../../app/workspace.ts'
import type { Classroom, Member } from '../../shared/api/v2/types.ts'
import { AssignmentSearch, normalize, pageOf } from '../../shared/assignmentSearch.tsx'
import { PagedResults } from '../../shared/components/PagedResults.tsx'
import { classroomError } from './classroom.ts'
import { ClassIcon, DirectoryMessage, RoomName, type DirectoryRoom } from './ClassDirectory.tsx'
import { ClassDialog, type ClassAction } from './ClassDialog.tsx'

type Props = {
  room: DirectoryRoom
  api: V2Client
  done: (message: string, saved?: Classroom) => void
}

function initials(name: string) {
  return name.trim().split(/\s+/u).slice(-2).map(part => Array.from(part)[0]).join('').toUpperCase()
}

export function ClassRoster({ room, api, done }: Props) {
  const { ui } = useLanguage()
  const [members, setMembers] = useState<Member[]>()
  const [error, setError] = useState('')
  const [version, refresh] = useState(0)
  const [action, setAction] = useState<ClassAction>()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const panel = useRef<HTMLDivElement>(null)
  const [restore, setRestore] = useState<number>()
  const reload = () => refresh(n => n + 1)

  useEffect(() => api.onMembersChange(room.id, () => refresh(n => n + 1)), [api, room.id])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setError('')
    setMembers(undefined)
    void api.listMembers(room.id, signal).then(list => {
      if (!signal.aborted) setMembers(list)
    }).catch(cause => { if (!signal.aborted) setError(classroomError(cause, 'read')) })
    return () => controller.abort()
  }, [api, room.id, version])

  const index = useMemo(() => members?.map((member, i) => ({
    ...member, tone: i % 4, name: normalize(member.display_name), code: normalize(member.student_code),
  })) ?? [], [members])
  const term = normalize(search)
  const matches = term ? index.filter(m => m.name.includes(term) || m.code.includes(term)) : index
  const result = pageOf(matches, page, 20)

  useLayoutEffect(() => {
    if (!members) return
    if (page !== result.page) setPage(result.page)
    if (restore === undefined) return
    const buttons = panel.current?.querySelectorAll<HTMLButtonElement>('tbody button')
    const target = buttons?.[Math.min(restore, buttons.length - 1)] ??
      panel.current?.querySelector<HTMLElement>('input[type=search], .button-primary')
    target?.focus()
    setRestore(undefined)
  }, [members, page, result.page, restore])

  function filter(value: string) {
    setSearch(value)
    setPage(1)
    const list = panel.current?.querySelector('.paged-results')
    if (list) list.scrollTop = 0
  }

  return <div className="roster-body" ref={panel}>
    <div className="panel-heading">
      <div className="directory-title">
        <ClassIcon name="folder" />
        <div>
          <h2 title={room.label}><RoomName room={room} /></h2>
          <p>{members ? members.length + ' ' + ui(members.length === 1 ? 'student' : 'students') : ui('Class roster')}</p>
        </div>
      </div>
      <button type="button" className="button button-secondary class-invite" aria-label={ui('Invite')} title={ui('Invite')}
        onClick={() => setAction({ kind: 'invite', room })}><ClassIcon name="invite" /><span>{ui('Invite')}</span></button>
      <button type="button" className="directory-icon class-options-trigger" aria-label={ui('Class options for') + ' ' + room.label}
        aria-haspopup="dialog" title={ui('Class options')} onClick={() => setAction({ kind: 'options', room })}><ClassIcon name="more" /></button>
    </div>
    <div className="roster-tools">
      {!!members?.length && <AssignmentSearch label={ui('Search by name or student code')} placeholder={ui('Search by name or student code')}
        value={search} onChange={filter} />}
      <button type="button" className="button button-primary" disabled={!members}
        onClick={() => setAction({ kind: 'add', room })}><ClassIcon name="add" />{ui('Add students')}</button>
    </div>
    {error ? <DirectoryMessage error title={ui('Could not load students')}><p>{ui(error)}</p>
      <button className="button button-secondary" onClick={reload}>{ui('Retry')}</button>
    </DirectoryMessage> : !members ? <DirectoryMessage title={ui('Loading students…')}>{ui('Checking the class roster.')}</DirectoryMessage>
    : members.length === 0 ? <DirectoryMessage title={ui('No students yet')}>
      <p>{ui('Add students by code or invite them with a class code.')}</p>
    </DirectoryMessage> : <>
      {!matches.length ? <DirectoryMessage title={ui('No matching students')}>
        <button className="text-link" onClick={() => filter('')}>{ui('Clear search')}</button>
      </DirectoryMessage> :
      <PagedResults page={result.page} pages={result.pages} setPage={setPage} compact={{ item: 'student', range: result.range }}>
        <table className="directory-table" aria-label={ui('Students')}>
          <thead><tr><th scope="col">{ui('Name')}</th><th scope="col">{ui('Student code')}</th><th scope="col"><span className="sr-only">{ui('Actions')}</span></th></tr></thead>
          <tbody>{result.items.map(member => <tr key={member.student_id}>
            <td><span className="roster-person">
              <span className={'roster-initial tone-' + member.tone} aria-hidden="true">{initials(member.display_name)}</span>
              {member.display_name}
            </span></td>
            <td>{member.student_code}</td>
            <td><button type="button" className="directory-icon" aria-label={ui('Remove') + ' ' + member.student_code}
              title={ui('Remove student')} onClick={() => setAction({ kind: 'remove', room, member })}><ClassIcon name="remove" /></button></td>
          </tr>)}</tbody>
        </table>
      </PagedResults>}
    </>}
    {action && <ClassDialog action={action} api={api} close={() => setAction(undefined)} refresh={reload}
      done={(message, saved) => {
        if (action.kind === 'remove') {
          const position = result.items.findIndex(m => m.student_id === action.member.student_id)
          setRestore(result.items.length === 1 && result.page > 1 ? 19 : Math.max(0, position))
        }
        if (action.kind === 'add') filter('')
        setAction(undefined)
        done(message, saved)
      }} />}
  </div>
}
