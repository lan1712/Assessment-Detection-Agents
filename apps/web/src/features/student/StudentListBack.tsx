import { useLanguage } from '../../i18n/LanguageProvider.tsx'
import { Link } from 'react-router'
import { filters } from './assignments/catalog.ts'

const labels = {
  '/student/assignments': 'Back to my assignments',
  '/student/submit': 'Back to ready assignments',
  '/student/dashboard': 'Back to overview',
  '/student/results': 'Back to my results',
}

export type StudentList = { listPath: keyof typeof labels; listSearch: string; listKey?: string }

// History can be missing on a direct visit. Carry only list controls, never a return URL.
export function studentList(state: unknown): StudentList | undefined {
  if (!state || typeof state !== 'object') return
  const { listPath, listSearch, listKey } = state as Partial<StudentList>
  if (typeof listPath !== 'string' || !Object.hasOwn(labels, listPath)) return
  const search = new URLSearchParams()
  if (typeof listSearch === 'string' && listPath !== '/student/dashboard') {
    // Match the list's first-value semantics, including malformed or repeated keys.
    const params = new URLSearchParams(listSearch)
    const query = params.get('q')
    const status = params.get('status')
    const page = Number(params.get('page'))
    if (query && listPath !== '/student/results') search.set('q', query)
    if (status && listPath === '/student/assignments' && Object.hasOwn(filters, status)) search.set('status', status)
    if (Number.isSafeInteger(page) && page > 0) search.set('page', String(page))
  }
  return { listPath, listSearch: search.size ? '?' + search : '', listKey: typeof listKey === 'string' ? listKey : undefined }
}

export function StudentListBack({ origin }: { origin?: StudentList }) {
  const { ui } = useLanguage()
  const pathname = origin?.listPath ?? '/student/assignments'
  return <Link className="text-link" state={{ listKey: origin?.listKey }}
    to={{ pathname, search: origin?.listSearch }}>{ui(labels[pathname])}</Link>
}
