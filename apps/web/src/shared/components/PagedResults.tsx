import { useLanguage } from '../../i18n/LanguageProvider.tsx'
import { createContext, useContext, useId, useLayoutEffect, useRef, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { useLocation } from 'react-router'

// Keep one pending user action in this workspace, even when a page is refetched and remounted.
type Intent = { page: number; path: string } | { key: string; href: string; index: number; rowHref?: string }
const Pending = createContext<RefObject<Intent | null> | null>(null)

export function ListNavigation({ children }: { children: ReactNode }) {
  const pending = useRef<Intent | null>(null)
  return <Pending.Provider value={pending}>{children}</Pending.Provider>
}

function linksTo(list: HTMLElement, href: string) {
  return Array.from(list.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(link => link.href === href)
}

type Props = {
  page: number; pages: number; setPage: (page: number) => void; children: ReactNode
  more?: boolean
  loading?: boolean
  numberedRange?: string
  compact?: { item: string; range: string; scrollPage?: boolean }
}

export function PagedResults({ page, pages, setPage, children, compact, numberedRange, more, loading }: Props) {
  const { ui } = useLanguage()
  const shared = useContext(Pending)
  // Two independently scrolling directories must never consume each other's focus.
  const local = useRef<Intent | null>(null)
  const pending = compact ? local : shared
  const location = useLocation()
  const id = useId()
  const results = useRef<HTMLDivElement>(null)
  const label = 'Page ' + page + (more ? '' : ' of ' + pages)

  useLayoutEffect(() => {
    const list = results.current
    const intent = pending?.current
    if (!pending || !intent || !list) return
    // Wait for the action link to replace its placeholder before restoring focus.
    if (loading && !('page' in intent)) return
    pending.current = null
    let target: HTMLElement = list
    if ('page' in intent) {
      if (intent.path !== location.pathname || intent.page !== page) return
    } else {
      if (intent.key !== location.key && intent.key !== location.state?.listKey) return
      const matches = linksTo(list, intent.href)
      const row = intent.rowHref ? linksTo(list, intent.rowHref)[0] : undefined
      target = matches[intent.index] ?? matches[0] ?? row ?? list
    }
    // Paging inside a dialog should reveal the first result without stealing focus.
    if (compact && !compact.scrollPage) list.scrollTop = 0
    // A slow response must not take the user out of a search field.
    if (document.activeElement?.matches('input, textarea, select, dialog *')) return
    target.focus({ preventScroll: true })
    if (!compact || compact.scrollPage) target.scrollIntoView({ block: target === list ? 'start' : 'center' })
  }, [pending, loading, location.key, location.pathname, location.state, page, compact?.item, compact?.scrollPage])

  function remember(event: MouseEvent<HTMLDivElement>) {
    if (!pending || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const link = event.target instanceof Element && event.target.closest('a[href]')
    if (link instanceof HTMLAnchorElement && !link.target) {
      // A title and a row action can share a URL. The action may disappear while status is loading.
      pending.current = {
        key: location.key, href: link.href, index: linksTo(event.currentTarget, link.href).indexOf(link),
        rowHref: link.closest('tr')?.querySelector<HTMLAnchorElement>('a[href]')?.href,
      }
    }
  }

  function move(next: number) {
    if (pending) pending.current = { path: location.pathname, page: next }
    setPage(next)
  }

  return <>
    <div ref={results} id={id} className="paged-results" role="group" aria-label={ui(label)} tabIndex={-1} onClickCapture={remember}>
      {children}
    </div>
    {pages > 1 && compact && <nav className="directory-pagination" aria-label={ui(compact.item + ' pages')}>
      <span role="status">{ui(compact.range)}</span>
      <button type="button" aria-label={ui('Previous ' + compact.item + ' page')} aria-controls={id}
        disabled={page <= 1} onClick={() => move(page - 1)}><PageArrow previous /></button>
      <span>{page} / {pages}</span>
      <button type="button" aria-label={ui('Next ' + compact.item + ' page')} aria-controls={id}
        disabled={page >= pages} onClick={() => move(page + 1)}><PageArrow /></button>
    </nav>}
    {numberedRange !== undefined && <footer className="numbered-results">
      <span role="status">{numberedRange}</span>
      {pages > 1 && <nav aria-label={ui('Assignment pages')}>
        <button type="button" aria-label={ui('Previous page')} aria-controls={id}
          disabled={page === 1} onClick={() => move(page - 1)}><PageArrow previous /></button>
        {pageNumbers(page, pages).map((n, index) => n === null ? <span key={'gap' + index} aria-hidden="true">…</span>
          : <button key={n} type="button" aria-controls={id} aria-label={ui('Page ' + n)}
              aria-current={page === n ? 'page' : undefined} onClick={() => { if (page !== n) move(n) }}>{n}</button>)}
        <button type="button" aria-label={ui('Next page')} aria-controls={id}
          disabled={page === pages} onClick={() => move(page + 1)}><PageArrow /></button>
      </nav>}
    </footer>}
    {pages > 1 && !compact && numberedRange === undefined && <nav className="list-pagination" aria-label={ui('Assignment pages')}>
      <button className="button button-secondary" type="button" aria-controls={id} disabled={page <= 1} onClick={() => move(page - 1)}>{ui('Previous')}</button>
      <span aria-live="polite" aria-atomic="true">{ui(label)}</span>
      <button className="button button-secondary" type="button" aria-controls={id} disabled={page >= pages} onClick={() => move(page + 1)}>{ui('Next')}</button>
    </nav>}
  </>
}

function pageNumbers(page: number, pages: number): (number | null)[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1)
  const first = Math.min(Math.max(1, page - 1), pages - 2)
  const numbers: (number | null)[] = [first, first + 1, first + 2]
  if (first > 2) numbers.unshift(first === 3 ? 2 : null)
  if (first > 1) numbers.unshift(1)
  if (first + 3 < pages) numbers.push(first + 4 === pages ? pages - 1 : null)
  if (first + 2 < pages) numbers.push(pages)
  return numbers
}

function PageArrow({ previous }: { previous?: boolean }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" width="16" height="16" stroke="currentColor" fill="none"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"><path d={previous ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'} /></svg>
}
