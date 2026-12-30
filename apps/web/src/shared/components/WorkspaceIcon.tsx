const icons = {
  pause: 'M8 5v14 M16 5v14',
  play: 'M6 4v16l13-8z',
  overview: 'M3 4h7v7H3z M14 4h7v7h-7z M3 15h7v6H3z M14 15h7v6h-7z',
  tasks: 'M9 5H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-4 M9 3h6v4H9z M8 12h8 M8 16h6',
  plusbox: 'M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z M12 8v8 M8 12h8',
  rooms: 'M15 20v-1a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v1 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M16 4a3.5 3.5 0 0 1 0 6.7 M18 14.5c2 .5 4 2 4 5.5',
  send: 'M21.5 2.5 15 21.4l-4.7-7.7L2.5 9l19-6.5zm0 0L10.3 13.7',
  book: 'M3 18V6a3 3 0 0 1 3-3h14v18H6a2.5 2.5 0 0 1 0-5h14 M8 3v13 M12 8h4',
  compare: 'M4 4h10v13H4z M14 8h6v13H10v-4 M7 8h4 M7 12h2',
  activity: 'M2 12h5l3-8 4 16 3-8h5',
  fold: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2 M9 4v16 M16 9l-3 3 3 3',
  file: 'M6 2.5h8l5.5 5.7V20a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5Z M13.5 2.8V8h5.3 M10.2 12l-2.3 2.3 2.3 2.3m3.6-4.6 2.3 2.3-2.3 2.3',
  checked: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M7.8 12l2.8 2.8 5.6-5.6',
  draft: 'm4 16-1 5 5-1L20 8a2.8 2.8 0 0 0-4-4L4 16Zm9-9 4 4',
  right: 'm9.5 6 6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  reload: 'M20 5v5h-5M4 19v-5h5M20 10a8 8 0 0 0-14-3M4 14a8 8 0 0 0 14 3',
  flask: 'M9 3h6 M10 3v6l-6 9a2 2 0 0 0 2 3h12a2 2 0 0 0 2-3l-6-9V3M8 14h8',
  close: 'm6 6 12 12M6 18 18 6',
}

export type WorkspaceIconName = keyof typeof icons

export function WorkspaceIcon({ name }: { name: WorkspaceIconName }) {
  return <svg aria-hidden="true" className="workspace-icon" viewBox="0 0 24 24" width="19" height="19"
    fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name]} />
  </svg>
}

export function WorkspaceLogo() {
  return <svg className="workspace-logo" aria-hidden="true" viewBox="0 0 36 36">
    <rect width="36" height="36" rx="10" fill="#735cf2"/>
    <path d="M25.8 10.8 20.3 7.6a4.6 4.6 0 0 0-4.6 0L9.4 11.3a4 4 0 0 0-2 3.5v6.6a4 4 0 0 0 2 3.5l6.3 3.6a4.6 4.6 0 0 0 4.6 0l5.5-3.2-5.6-3.2-2.2 1.3-4.7-2.7v-5.4l4.7-2.7 2.2 1.3Z" fill="white"/>
    <path d="m20.2 13.9 5.6-3.1v6.4l-5.6 3.2Z" fill="#c3bbff"/></svg>
}
