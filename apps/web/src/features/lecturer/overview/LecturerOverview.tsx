import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import type { V2Client } from '../../../app/workspace.ts'
import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { useTimeZone } from '../../../i18n/TimeZoneProvider.tsx'
import { AssignmentSearch, pageOf } from '../../../shared/assignmentSearch.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { WorkspaceIcon } from '../../../shared/components/WorkspaceIcon.tsx'
import { ClassPicker } from '../../classes/ClassPicker.tsx'
import { ClassIcon, useDirectory } from '../../classes/ClassDirectory.tsx'
import type { Delivery } from '../../../shared/api/v2/types.ts'
import { dateInput } from '../../../shared/timeZone.ts'
import { kinds, latest, limits, schedule, sources, useBatch, type Kind } from './workload.ts'
import './overview.css'

function Pager({ data, change, label }: {
  data: { page: number; pages: number }; change: (page: number) => void; label: string
}) {
  const { ui } = useLanguage()
  if (data.pages < 2) return null
  return <div className="ld-pager">
    <span className="ld-page-label">{label}</span>
    <button aria-label={ui('Previous') + ' · ' + label} disabled={data.page === 1} onClick={() => change(data.page - 1)}>‹</button>
    <span aria-live="polite">{data.page} / {data.pages}</span>
    <button aria-label={ui('Next') + ' · ' + label} disabled={data.page === data.pages} onClick={() => change(data.page + 1)}>›</button>
  </div>
}

export function LecturerOverview({ api }: { api: V2Client }) {
  const { ui, language } = useLanguage()
  const { zone } = useTimeZone()
  const tr = (en: string, vi: string) => language === 'vi' ? vi : en
  const [refresh, reload] = useState(0)
  const [roomUpdate, updateRooms] = useState(0)
  const [revisionUpdate, updateLibrary] = useState(0)
  const [now, setNow] = useState(Date.now)
  const [snapshot, setSnapshot] = useState(Date.now)
  useEffect(() => api.onClassesChange(() => updateRooms(n => n+1)), [api])
  useEffect(() => api.onRevisionsChange(() => updateLibrary(n => n+1)), [api])
  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 30000)
    return () => window.clearInterval(tick)
  }, [])
  const classes = useBatch(api, sources.classes, ['classes'], refresh + roomUpdate, true)
  const library = useBatch(api, sources.revisions, ['library'], refresh + revisionUpdate)
  const [search, setSearch] = useState('')
  const [scope, setScope] = useState('')
  const [searchPage, setSearchPage] = useState(1)
  const [group, setGroup] = useState(1)
  const [checkPage, setChecks] = useState(1)
  const [duePage, setDue] = useState(1)
  const [jobPage, setJobs] = useState(1)
  const [filter, setFilter] = useState<Kind | ''>('')
  const [active, setActive] = useState(false)
  const [approval, setApproval] = useState('')
  const [libraryPage, setLibrary] = useState(1)

  const { index, matches } = useDirectory(classes.values[0] ?? undefined, search)
  const selected = index.find(item => item.id === scope)
  const rooms = pageOf(index, group, limits.classes)
  const visible = selected ? [selected] : rooms.items
  const switchScope = (id: string, page = 1) => {
    setNow(Date.now())
    setScope(id)
    setGroup(page)
    setChecks(1)
    setDue(1)
    setJobs(1)
    setFilter('')
    setActive(false)
    setSearch('')
  }
  const [scheduleUpdate, updateSchedules] = useState(0)
  const [gradeUpdate, updateGrades] = useState(0)
  const classIds = visible.map(r => r.id).join(',')
  useEffect(() => {
    const off = classIds.split(',').filter(Boolean).map(id =>
      api.onScheduleChange(id, () => updateSchedules(n => n + 1), 'both'))
    return () => off.forEach(stop => stop())
  }, [api, classIds])
  const schedules = useBatch(api, sources.deliveries, visible.map(r => r.id), refresh + scheduleUpdate)
  const waiting = classes.loading || schedules.loading
  const failed = classes.error || schedules.error
  const { open, due, checks } = useMemo(() => schedule(
    waiting ? [] : schedules.values.flatMap(list => list ?? []), now, zone
  ), [waiting, schedules.values, now, zone])
  const upcoming = pageOf(due, duePage, limits.due)
  const batch = pageOf(checks, checkPage, limits.checks)
  const progress = useBatch(api, sources.preview, upcoming.items.map(d => d.id), refresh)
  const gradeIds = batch.items.map(d => d.id).join(',')
  useEffect(() => {
    const off = gradeIds.split(',').filter(Boolean).map(id =>
      api.onGradebookChange(id, () => updateGrades(n => n + 1)))
    return () => off.forEach(stop => stop())
  }, [api, gradeIds])
  const totals = useBatch(api, sources.counts, batch.items.map(d => d.id), refresh + gradeUpdate)
  const jobs = kinds.flatMap(kind => batch.items.flatMap((row, i) => {
    const count = totals.values[i]?.[kind]
    return count && (kind !== 'grade' || row.status === 'CLOSED') ? [{ row, kind, count }] : []
  }))
  const queue = pageOf(jobs.filter(j => !filter || j.kind === filter), jobPage, limits.jobs)
  const choose = (kind: Kind | '') => { setFilter(kind); setJobs(1) }
  const openCount = (id: string) => open.filter(d => d.class_id === id).length
  const running = visible.filter(r => openCount(r.id))
  const found = pageOf(matches, searchPage, limits.classes)
  const directory = search ? found.items : active ? running :
    [...visible].sort((a,b) => openCount(b.id) - openCount(a.id))
  const revisions = library.values[0]
  const titles = useMemo(() => new Map(revisions?.map(r => [r.revision_id, r.title])), [revisions])
  const tasks = useMemo(() => latest(revisions ?? []), [revisions])
  const items = pageOf(tasks.filter(r => !approval || String(r.approved) === approval), libraryPage, limits.library)
  const labels = { grade: tr('To grade','Cần chấm'), review: ui('Pending review'), viva: ui('Viva required') }
  const title = (d: Delivery) => titles.get(d.revision_id) ?? ui('Assignment') + ' · ' + d.revision_id.slice(-6)
  const subtitle = (d: Delivery) => visible.find(r => r.id === d.class_id)?.label + ' · ' + d.id.slice(-6)
  const href = (d: Delivery, kind?: Kind) => '/lecturer/' + (kind === 'viva' ? 'similarity-viva' : 'gradebook') +
    '?class=' + d.class_id + '&delivery=' + d.id + (kind ? '&queue=' + kind : '')
  const busy = waiting || totals.loading
  const missing = failed || totals.error
  const reloadAll = () => { setNow(Date.now()); setSnapshot(Date.now()); reload(n => n+1) }
  const empty = (message: string) => <p className="ld-message" role="status">{message}</p>
  const fallback = waiting ? ui('Loading') : failed ? ui('List unavailable') : !index.length ? ui('No classes yet') : ''
  const all = tr('All classes','Tất cả lớp')
  const range = rooms.pages > 1 ? tr('Classes ','Lớp ') + ((rooms.page-1)*limits.classes+1) + '–' + Math.min(rooms.page*limits.classes,index.length) + ' / ' + index.length : all
  const queueLabel = tr('Grading queue','Việc cần xử lý')
  const dueLabel = tr('Due today','Hạn nộp hôm nay')
  const libraryLabel = tr('Assignment library','Thư viện đề')
  const openLabel = tr('Classes accepting work','Lớp đang nhận bài')
  const date = new Intl.DateTimeFormat(language, { timeZone: zone, dateStyle: 'full' }).format(now)
  return <div className="ld">
    <PageHeader title={ui('Overview')} description={date + ' · ' + dateInput(snapshot,zone).slice(11,16) + ' ' + zone + (selected ? '' : ' · ' + range)} action={<div className="ld-tools">
      {index.length > 0 && <ClassPicker rooms={index} current={selected?.id} onSelect={id => switchScope(id, rooms.page)}/>}
      {selected && <button className="text-link" onClick={() => switchScope('',rooms.page)}>← {range}</button>}
      <button className="button button-secondary" aria-label={ui('Refresh')} title={ui('Refresh')} disabled={waiting || library.loading || totals.loading || progress.loading} onClick={reloadAll}><ClassIcon name="refresh"/></button>
      <Link className="button button-primary" to="/lecturer/assignments/new">＋ {ui('Create assignment')}</Link>
    </div>}/>
    {(dateInput(now, zone).slice(0,10) !== dateInput(snapshot, zone).slice(0,10) || schedules.values.some(rows => rows?.some(d => {
      const time = Date.parse(d.status === 'SCHEDULED' ? d.opens_at : d.deadline_at)
      return (d.status === 'OPEN' || d.status === 'SCHEDULED') && time > snapshot && time <= now
    }))) && <p role="status" className="ld-warning">{tr('Schedule changed. Refresh to update.', 'Đã đến mốc mở hoặc đóng bài. Hãy tải lại lịch.')}</p>}
    {(missing || library.error || progress.error || upcoming.items.some((d,i) => progress.values[i] && progress.values[i]?.revision !== d.revision)) && <div className="ld-warning" role="alert">
      {tr('Some data is unavailable. Totals may be incomplete.', 'Một phần dữ liệu chưa tải được. Số liệu có thể chưa đầy đủ.')}
      <button className="text-link" disabled={busy || progress.loading || library.loading} onClick={reloadAll}>{ui('Retry')}</button>
    </div>}
    {batch.pages > 1 && <Pager label={tr('Grading totals by group of 5 deliveries','Số liệu chấm theo nhóm 5 đợt')} data={batch}
      change={n => { setChecks(n); setJobs(1) }}/>}
    <div className="ld-stats">
      {kinds.map((kind,i) => <button key={kind} data-tone={kind} aria-pressed={filter === kind} onClick={() => choose(filter === kind ? '' : kind)}>
        <i><WorkspaceIcon name={(['tasks','checked','compare'] as const)[i]}/></i>
        <span>{labels[kind]}<strong>{busy || missing || !index.length ? '—' : jobs.reduce((n,j) => j.kind === kind ? n+j.count : n,0)}</strong></span>
      </button>)}
      <button data-tone="open" aria-pressed={active} onClick={() => {setActive(!active);setSearch('')}}>
        <i><WorkspaceIcon name="rooms"/></i><span>{openLabel}<strong>{waiting || failed || !visible.length ? '—' : running.length + ' / ' + visible.length}</strong></span>
      </button>
    </div>
    <div className="ld-grid">
      <section className="ld-queue">
        <header><h2>{queueLabel} <small>{busy || missing ? '' : jobs.length}</small></h2>
          <select aria-label={queueLabel} value={filter} onChange={e => choose(e.target.value as Kind | '')}>
            <option value="">{ui('All')}</option>{kinds.map(k => <option key={k} value={k}>{labels[k]}</option>)}
          </select>
        </header>
        {busy ? empty(ui('Loading')) : !queue.items.length ? empty(missing ? ui('List unavailable') : fallback || tr('No matching work in this group','Không có việc phù hợp trong nhóm này')) :
          queue.items.map(({row,kind,count}) => <Link key={row.id+kind} className="ld-row" to={href(row, kind)}>
            <span><b title={title(row)}>{title(row)}</b><small title={subtitle(row)}>{subtitle(row)}</small></span>
            <em data-tone={kind}>{labels[kind]}</em><strong>{count}</strong><ClassIcon name="right"/>
          </Link>)}
        <Pager data={queue} change={setJobs} label={queueLabel}/>
      </section>
      <section>
        <header><h2>{dueLabel} <small>{failed ? '' : due.length || ''}</small></h2></header>
        {!due.length ? empty(fallback || tr('No more deadlines today','Hôm nay không còn hạn nộp')) : upcoming.items.map((row,i) => {
          const p = progress.values[i]
          return <Link key={row.id} to={href(row)} className="ld-due">
            <div><b title={title(row)}>{title(row)}</b><em data-tone="review">{dateInput(row.deadline_at,zone).slice(11,16)}</em></div>
            <small title={subtitle(row)}>{subtitle(row)}</small>
            {p && p.revision === row.revision ? <>
              <div>{tr('Submitted','Đã nộp')} {p.received}/{p.eligible}<span>{p.eligible ? Math.round(100*p.received/p.eligible)+'%' : '—'}</span></div>
              {p.eligible > 0 && <progress aria-label={title(row)} value={p.received} max={p.eligible}/>}
            </> : <small>{p === undefined ? ui('Loading') : ui('List unavailable')}</small>}
          </Link>
        })}
        <Pager data={upcoming} label={dueLabel} change={setDue}/>
      </section>
      <section className="class-overview ld-classes">
        <header><h2>{ui('My classes')}</h2><Link className="text-link" to="/lecturer/classes" state={{classFilter:search}}>
          {ui('Manage classes')} ({matches.length})</Link></header>
        <div className="ld-search"><AssignmentSearch label="Search classes" placeholder="Search classes" value={search} onChange={s => {setSearch(s);setSearchPage(1);setActive(false)}}/>
          <button aria-pressed={active} onClick={() => {setActive(!active);setSearch('')}}>{tr('Open','Đang mở')}</button>
        </div>
        {!directory.length && empty(fallback || ui('No matching classes'))}
        {directory.map(room => <div key={room.id} className="ld-row">
          <button aria-label={room.label} title={room.label} onClick={() => switchScope(room.id, rooms.page)}><ClassIcon name="folder"/><b>{room.label}</b></button>
          {!waiting && !failed && visible.some(r => r.id === room.id) && <small>{openCount(room.id)} {tr('open','đợt mở')}</small>}
          <Link aria-label={ui('Manage classes')+' · '+room.label} state={{classFilter:search}} to={'/lecturer/classes?class='+room.id}><ClassIcon name="right"/></Link>
        </div>)}
        {selected && !search && <Link className="ld-back text-link" to={'/lecturer/deliveries?class=' + selected.id}>
          {tr('View class schedule', 'Xem lịch giao bài')} →
        </Link>}
        {search && <Pager data={found} change={setSearchPage} label={ui('Search classes')}/>}
        {!selected && !search && <Pager data={rooms} change={n => switchScope('',n)} label={ui('My classes')}/>}
      </section>
      <section className="ld-library">
        <header><h2>{libraryLabel} <small>{tasks.length || ''}</small></h2><Link className="text-link" to="/lecturer/assignments">{tr('View library','Xem thư viện')} →</Link></header>
        {revisions && <div className="ld-tabs">{[['',ui('All')],['true',tr('Approved','Đã duyệt')],['false',tr('Draft','Bản nháp')]].map(([key,label]) =>
          <button key={key} aria-pressed={approval === key} onClick={() => {setApproval(key);setLibrary(1)}}>{label} {tasks.filter(t => !key || String(t.approved) === key).length}</button>)}</div>}
        {!items.items.length && empty(library.loading ? ui('Loading') : library.error ? ui('List unavailable') : tr('No matching assignments','Không có bài tập phù hợp'))}
        {items.items.map(r => <Link key={r.revision_id} className="ld-row" to={'/lecturer/assignments?revision='+r.revision_id}>
          <WorkspaceIcon name="file"/><span><b title={r.title}>{r.title}</b><small>v{r.version} · {r.revision_id.slice(-6)}</small></span>
          <em data-tone={r.approved ? 'open' : 'review'}>{r.approved ? tr('Approved','Đã duyệt') : tr('Draft','Bản nháp')}</em><ClassIcon name="right"/>
        </Link>)}
        <Pager data={items} change={setLibrary} label={libraryLabel}/>
      </section>
    </div>
  </div>
}
