import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLanguage } from '../../i18n/LanguageProvider.tsx'
import { useTimeZone } from '../../i18n/TimeZoneProvider.tsx'
import { Icon } from './ProfileArt.tsx'

const pageSize = 32
const common = ['auto', 'Asia/Ho_Chi_Minh', 'Asia/Singapore', 'Asia/Tokyo', 'UTC']
const aliases: Record<string, string> = {
  auto: 'Automatic', 'Asia/Ho_Chi_Minh': 'Vietnam', 'Asia/Tokyo': 'Japan',
}

function normalize(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replaceAll('đ', 'd').replace(/[_/]/g, ' ').replace(/utc([+-])(\d)(?=:|$)/, (_, sign, hour) => 'utc' + sign + '0' + hour)
}

function describe(zone: string, ui: (label: string) => string, automatic: string) {
  const id = zone === 'auto' ? automatic : zone
  const name = aliases[zone] ? ui(aliases[zone]) : id.split('/').at(-1)!.replaceAll('_', ' ')
  const search = normalize([name, id, aliases[zone],
    zone === 'Asia/Ho_Chi_Minh' ? 'Việt Nam Hà Nội Saigon' : zone === 'Asia/Tokyo' ? 'Nhật Bản' : '',
  ].join(' '))
  return { zone, name, id, search }
}

function utcOffset(timeZone: string, instant: number) {
  const format = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' })
  const offset = format.formatToParts(instant).find(part => part.type === 'timeZoneName')!.value
  return offset === 'GMT' ? 'UTC+00:00' : offset.replace('GMT', 'UTC')
}

export function TimeZonePicker() {
  const { ui } = useLanguage()
  const { preference, setZone, zone, automaticZone } = useTimeZone()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const current = describe(preference, ui, automaticZone)
  return <div className="pf-pref">
    <dt id="pfZoneLabel">{ui('Time zone')}</dt>
    <dd>
      <Icon name="clock" />
      <button ref={trigger} type="button" id="pfZone" aria-haspopup="dialog" aria-expanded={open}
        aria-labelledby="pfZoneLabel pfZoneValue" onClick={() => setOpen(true)}>
        <span id="pfZoneValue">{current.name} ({utcOffset(zone, Date.now())})</span>
      </button>
      <Icon name="down" size={17} />
      {open && <ZoneList anchor={trigger.current!} selected={preference} close={() => setOpen(false)}
        choose={zone => { setZone(zone); setOpen(false) }} />}
    </dd>
  </div>
}

function ZoneList({ anchor, selected, choose, close }: {
  anchor: HTMLButtonElement; selected: string; choose: (zone: string) => void; close: () => void
}) {
  const { ui } = useLanguage()
  const panel = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(selected)
  const [limit, setLimit] = useState(pageSize)
  const { automaticZone } = useTimeZone()
  const options = useMemo(() => {
    const zones = Intl.supportedValuesOf?.('timeZone') ?? ['Asia/Bangkok', 'Asia/Seoul', 'Europe/London', 'America/New_York', 'Australia/Sydney']
    return [...new Set([...common, selected, ...zones])].filter(id => id !== 'Asia/Saigon' || selected === id)
      .map(id => describe(id, ui, automaticZone))
  }, [selected, ui, automaticZone])
  // Ordinary city searches need no offsets outside the visible page. Keep
  // only strings in this dialog, not hundreds of Intl formatters in the SPA.
  const offsetFor = useMemo(() => {
    const offsets = new Map<string, string>()
    const instant = Date.now()
    return (id: string) => {
      if (!offsets.has(id)) offsets.set(id, utcOffset(id, instant))
      return offsets.get(id)!
    }
  }, [])
  const search = normalize(query.trim())
  const byOffset = /[+\-\d:]|^utc/.test(search)
  const matches = options.filter(option => option.search.includes(search)
    || (byOffset && offsetFor(option.id).toLowerCase().includes(search)))
  const visible = matches.slice(0, limit)
  const tabStop = visible.some(option => option.zone === active) ? active : visible[0]?.zone

  useLayoutEffect(() => {
    const dialog = panel.current!
    function place() {
      const rect = anchor.getBoundingClientRect()
      const width = Math.min(Math.max(340, rect.width), window.innerWidth - 24)
      const above = rect.top > window.innerHeight - rect.bottom
      const space = above ? rect.top : window.innerHeight - rect.bottom
      dialog.style.width = width + 'px'
      dialog.style.left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12)) + 'px'
      dialog.style.maxHeight = Math.min(348, Math.max(150, space - 20)) + 'px'
      dialog.style.top = above ? 'auto' : rect.bottom + 6 + 'px'
      dialog.style.bottom = above ? window.innerHeight - rect.top + 6 + 'px' : 'auto'
    }
    place()
    dialog.showModal()
    window.addEventListener('resize', place)
    return () => { window.removeEventListener('resize', place); dialog.close(); anchor.focus({ preventScroll: true }) }
  }, [anchor])

  return <dialog id="pfZonePanel" ref={panel} aria-labelledby="pfZoneLabel"
    onCancel={event => { event.preventDefault(); event.stopPropagation(); close() }}
    onClick={event => {
      if (event.target !== event.currentTarget) return
      const rect = event.currentTarget.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close()
    }}>
    <div className="pf-zone-search">
      <input id="pfFind" type="search" autoComplete="off" aria-label={ui('Search time zones')}
        placeholder={ui('Search city or UTC offset')} value={query}
        onChange={event => { setQuery(event.target.value); setLimit(pageSize); list.current!.scrollTop = 0 }}
        onKeyDown={event => {
          if (event.key === 'Enter' && matches.length === 1) choose(matches[0].zone)
          if (event.key === 'ArrowDown') { event.preventDefault(); list.current?.querySelector('button')?.focus() }
        }} />
      <button type="button" aria-label={ui('Close')} onClick={close}><Icon name="close" /></button>
    </div>
    <div id="pfZoneList" ref={list} onScroll={event => {
      const { scrollHeight, scrollTop, clientHeight } = event.currentTarget
      if (limit < matches.length && scrollHeight - scrollTop - clientHeight < 180) setLimit(limit + pageSize)
    }} onKeyDown={event => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      const item = event.target as HTMLButtonElement
      const next = event.key === 'ArrowDown' ? item.nextElementSibling : item.previousElementSibling
      if (next instanceof window.HTMLElement) next.focus()
      else if (event.key === 'ArrowUp') panel.current?.querySelector('input')?.focus()
    }}>
      {!matches.length && <p role="status">{ui('No matching time zones.')}</p>}
      {visible.map(({ zone, name, id }, index) => <button key={zone} type="button" aria-pressed={selected === zone}
        tabIndex={zone === tabStop ? 0 : -1} onFocus={() => {
          setActive(zone)
          if (index === limit - 1 && limit < matches.length) setLimit(limit + pageSize)
        }} onClick={() => choose(zone)}>
        <span>{name}<small>{id}</small></span><span>{offsetFor(id)}</span>
        {selected === zone && <Icon name="copied" size={17} />}
      </button>)}
    </div>
  </dialog>
}
