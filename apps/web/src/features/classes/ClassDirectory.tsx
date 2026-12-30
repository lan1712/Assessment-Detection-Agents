import { useMemo, type ReactNode } from 'react'
import type { Classroom } from '../../shared/api/v2/types.ts'
import { normalize } from '../../shared/normalize.ts'
import './classroom.css'

const paths = {
  folder: 'M3 7V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7Zm0 3h18',
  right: 'm9 6 6 6-6 6',
  back: 'M20 12H4m7-7-7 7 7 7',
  check: 'm4 12 5 5 11-11',
  add: 'M5 12h14m-7-7v14',
  student: 'M15 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM3 21a8 8 0 0 1 16 0M20 8v6m-3-3h6',
  refresh: 'M21 4v6h-6M20 9a9 9 0 1 0 0 7',
  more: 'M4 12h1M11.5 12h1M19 12h1',
  invite: 'M14 14a6 6 0 1 0-4-4l-7 7v4h4v-3h3z M16 8h.1',
  remove: 'M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M3 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M17 11h5',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  close: 'M6 6l12 12M6 18 18 6',
}

export function ClassIcon({ name }: { name: keyof typeof paths }) {
  return <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" aria-hidden="true"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth={name === 'more' ? 3 : 1.75}><path d={paths[name]} /></svg>
}

export function RoomName({ room }: { room: DirectoryRoom }) {
  return <><span className="room-name">{room.name}</span>{room.name !== room.label &&
    <small className="room-id">{room.label.slice(room.name.length)}</small>}</>
}

export function ClassLabel({ name, active, room }: { name: string; active?: boolean; room?: DirectoryRoom }) {
  return <><ClassIcon name="folder" /><span>{room ? <RoomName room={room} /> : name}</span><ClassIcon name={active ? 'check' : 'right'} /></>
}

export function DirectoryMessage({ title, children, error }: { title: string; children?: ReactNode; error?: boolean }) {
  return <div className="directory-message" role={error ? 'alert' : 'status'}><h3>{title}</h3>{children}</div>
}

export function useDirectory(rooms: Classroom[] | undefined, search: string) {
  const index = useMemo(() => {
    const names = new Map<string, number>()
    for (const room of rooms ?? []) names.set(room.name, (names.get(room.name) ?? 0) + 1)
    return rooms?.map(room => {
      const label = names.get(room.name)! > 1 ? room.name + ' · ID ' + room.id.slice(-6) : room.name
      return { ...room, label, searchable: normalize(label) }
    }) ?? []
  }, [rooms])
  const term = normalize(search)
  const matches = useMemo(() => term ? index.filter(row => row.searchable.includes(term)) : index, [index, term])
  return { index, matches }
}

export type DirectoryRoom = ReturnType<typeof useDirectory>['index'][number]
