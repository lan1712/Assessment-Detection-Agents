import { useLanguage } from '../../i18n/LanguageProvider.tsx'
import { useId, useState } from 'react'
import type { Classroom } from '../../shared/api/v2/types.ts'
import { AssignmentSearch, pageOf } from '../../shared/assignmentSearch.tsx'
import { PagedResults } from '../../shared/components/PagedResults.tsx'
import { ClassIcon, ClassLabel, DirectoryMessage, useDirectory } from './ClassDirectory.tsx'
import { ClassModal } from './ClassModal.tsx'

type Props = {
  rooms: Classroom[]
  current?: string
  schedule?: boolean
  onSelect: (id: string) => void
}

export function ClassPicker({ rooms, current, onSelect, schedule }: Props) {
  const { ui } = useLanguage()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const { index, matches } = useDirectory(rooms, search)
  const active = index.find(room => room.id === current)
  const label = useId()
  const result = pageOf(matches, page, 10)
  function filter(value: string) {
    setSearch(value)
    setPage(1)
  }
  return <>
    {current !== undefined && !active && <p role="alert" className="field-error">{ui('Class no longer available. Choose another class.')}</p>}
    <button type="button" className="button button-secondary class-picker" aria-haspopup="dialog"
      aria-label={current === undefined ? ui('Select a class') : ui('Change class')} aria-describedby={label}
      onClick={() => { filter(''); setOpen(true) }}>
      {schedule && <ClassIcon name="folder" />}
      <span id={label}>{schedule && active
        ? <>{active.name}<small>ID {active.id.slice(-6)}</small></>
        : active?.label ?? ui('Select a class')}</span>
      <ClassIcon name="right" />
    </button>
    {open && <ClassModal title={ui('Select class')} close={() => setOpen(false)}>
      <div className="class-chooser">
        <AssignmentSearch label={ui('Search classes')} placeholder={ui('Search classes')} value={search} onChange={filter} />
        {!matches.length ? <DirectoryMessage title={ui('No matching classes')}>
          <button type="button" className="text-link" onClick={() => filter('')}>{ui('Clear search')}</button>
        </DirectoryMessage> :
        <PagedResults key={search} page={result.page} pages={result.pages} setPage={setPage}
          compact={{ item: 'class', range: result.range }}>
          {result.items.map(room =>
            <button key={room.id} type="button" className="directory-row" aria-pressed={active?.id === room.id}
              onClick={() => { setOpen(false); if (room.id !== active?.id) onSelect(room.id) }}>
              <ClassLabel name={room.label} active={active?.id === room.id} />
            </button>)}
        </PagedResults>}
      </div>
    </ClassModal>}
  </>
}
