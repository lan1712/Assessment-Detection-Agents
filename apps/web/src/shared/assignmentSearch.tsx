import { useSearchParams } from 'react-router'

type Item = { title: string; status: string; deadline_at: string | null; language: string }

export function normalize(value: string) {
  return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
}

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
  return { items: list.slice((page - 1) * size, page * size), page, pages }
}

export function useListQuery(statuses: readonly string[], allowLanguage = false) {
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
    sort: <label className="gradebook-filter">Sort<select value={order} onChange={e => change('sort', e.target.value)}>
      <option value="">Default</option><option value="deadline">Deadline</option><option value="title">Title</option><option value="status">Assignment status</option>
    </select></label>,
  }
}

export function Pages({ page, pages, setPage }: { page: number; pages: number; setPage: (n: number) => void }) {
  if (pages <= 1) return null
  return <nav className="form-actions" aria-label="Assignment pages">
    <button className="button button-secondary" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
    <span aria-live="polite">Page {page} of {pages}</span>
    <button className="button button-secondary" type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
  </nav>
}
