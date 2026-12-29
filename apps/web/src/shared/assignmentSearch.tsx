import { useLanguage } from '../i18n/LanguageProvider.tsx'
import { normalize } from './normalize.ts'
import { useSearchParams } from 'react-router'

type Item = { title: string; status: string; deadline_at: string | null; language: string }

export { normalize }

export function findAssignments<T extends Item>(items: T[], query: string, order: string) {
  const term = normalize(query)
  const found = items.filter(item => normalize(item.title + ' ' + (item.language === 'cpp' ? 'cpp C++' : item.language)).includes(term))
  const due = (item: Item) => Date.parse(item.deadline_at ?? '') || Infinity
  if (order === 'deadline') found.sort((a,b) => due(a) - due(b))
  if (order === 'title') found.sort((a,b) => a.title.localeCompare(b.title, 'vi', { numeric: true }))
  if (order === 'status') found.sort((a,b) => a.status.localeCompare(b.status))
  return found
}

export function pageOf<T>(list: T[], requested: number, size: number) {
  const pages = Math.max(1, Math.ceil(list.length / size))
  const page = Math.max(1, Math.min(pages, Number.isSafeInteger(requested) ? requested : 1))
  const start = (page - 1) * size
  const items = list.slice(start, start + size)
  const bounds = items.length === 1 ? String(start + 1) : `${start + 1}–${start + items.length}`
  const range = items.length ? `${bounds} of ${list.length}` : ''
  return { items, page, pages, range }
}

export function AssignmentSearch({ value, onChange, placeholder, label = 'Search assignments' }: {
  value: string; onChange: (search: string) => void; placeholder: string; label?: string
}) {
  const { ui } = useLanguage()
  return <label className="search-field">
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" />
    </svg>
    <span className="sr-only">{ui(label)}</span>
    <input type="search" placeholder={ui(placeholder)} value={value} onChange={event => onChange(event.target.value)} />
  </label>
}

export function useListQuery(statuses: readonly string[], allowLanguage = false) {
  const { ui } = useLanguage()
  const [params, setParams] = useSearchParams()
  const statusParam = params.get('status') ?? ''
  const lang = params.get('lang') ?? ''
  const sortParam = params.get('sort') ?? ''
  const order = ['deadline', 'title', 'status'].includes(sortParam) ? sortParam : ''
  function change(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (key !== 'page') next.delete('page')
    if (!value || (key !== 'q' && (value === 'All' || value === 'ALL')) || (key === 'page' && value === '1')) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }
  return {
    search: params.get('q') ?? '', status: statuses.includes(statusParam) ? statusParam : 'All', order,
    language: allowLanguage && ['cpp', 'python'].includes(lang) ? lang : 'All', requested: Number(params.get('page')) || 1,
    setPage: (n: number) => change('page', String(n)), setSearch: (v: string) => change('q', v),
    setStatus: (v: string) => change('status', v), setLanguage: (v: string) => change('lang', v),
    sort: <label className="gradebook-filter">{ui('Sort')}<select value={order} onChange={e => change('sort', e.target.value)}>
      <option value="">{ui('Default')}</option><option value="deadline">{ui('Deadline')}</option><option value="title">{ui('Title')}</option><option value="status">{ui('Assignment status')}</option>
    </select></label>,
  }
}
