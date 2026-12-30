import { useEffect, useMemo, useRef } from 'react'
import { Link, useLocation } from 'react-router'
import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
import type { RevisionSummary } from '../../../../shared/api/v2/types.ts'
import { AssignmentSearch, normalize, pageOf } from '../../../../shared/assignmentSearch.tsx'
import { DataTable } from '../../../../shared/components/DataTable.tsx'
import { FeedbackState } from '../../../../shared/components/FeedbackState.tsx'
import { PagedResults } from '../../../../shared/components/PagedResults.tsx'
import { WorkspaceIcon } from '../../../../shared/components/WorkspaceIcon.tsx'
import './revision-library.css'

const statuses = ['All', 'Approved', 'Draft'] as const
type Filters = { search: string; status: typeof statuses[number]; page: number }
export const initialFilters: Filters = { search: '', status: 'All', page: 1 }
type Props = {
  rows?: RevisionSummary[]
  error: string
  filters: Filters
  setFilters: (filters: Filters) => void
  reload: () => void
}

function label(row: RevisionSummary) {
  return `${row.title} · v${row.version} · ${row.revision_id.slice(-6)}`
}

export function RevisionLibrary({ rows, error, filters, setFilters, reload }: Props) {
  const { ui } = useLanguage()
  const { key: listKey } = useLocation()
  const tools = useRef<HTMLDivElement>(null)
  const refresh = useRef<HTMLButtonElement>(null)
  const loading = !rows && !error
  const { status, search } = filters
  const query = normalize(search)
  const { results, counts } = useMemo(() => {
    if (!rows) return { results: [], counts: null }
    const matches = query ? rows.filter(row =>
      normalize(row.title + ' ' + row.revision_id.slice(-6)).includes(query) || row.revision_id.toLowerCase() === query) : rows
    const approved = matches.filter(row => row.approved)
    const results = status === 'All' ? matches : status === 'Approved' ? approved : matches.filter(row => !row.approved)
    return { results, counts: { All: matches.length, Approved: approved.length, Draft: matches.length - approved.length } }
  }, [rows, query, status])
  const { items, page, pages, range } = pageOf(results, filters.page, 10)

  // Reconcile the stored page only after the replacement list is available.
  useEffect(() => {
    if (rows && filters.page !== page) setFilters({ ...filters, page })
  }, [rows, filters, page, setFilters])

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.key !== '/' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
      if (document.querySelector('dialog[open]') || document.activeElement?.closest('input, textarea, select, [contenteditable]')) return
      event.preventDefault()
      tools.current?.querySelector('input')?.focus()
    }
    document.addEventListener('keydown', focusSearch)
    return () => document.removeEventListener('keydown', focusSearch)
  }, [])

  function changeSearch(search: string) {
    setFilters({ ...filters, search, page: 1 })
  }
  function clear() {
    setFilters(initialFilters)
    tools.current?.querySelector('input')?.focus()
  }

  return <section className="revision-library" aria-label={ui('Assignment library')}>
    <div className="revision-toolbar">
      <div className="revision-filters" role="group" aria-label={ui('Test approval')}>
        {statuses.map(value => <button type="button" key={value} aria-pressed={status === value}
          onClick={() => setFilters({ ...filters, status: value, page: 1 })}>
          {ui(value)}<span>{counts?.[value] ?? '–'}</span>
        </button>)}
      </div>
      <div className="revision-tools" ref={tools} onKeyDown={event => {
        if (event.key === 'Escape' && search && event.target === tools.current?.querySelector('input')) {
          event.preventDefault()
          changeSearch('')
        }
      }}>
        <AssignmentSearch value={search} onChange={changeSearch}
          placeholder="Search by title or ID" label="Search assignments by title or revision ID" />
        {search ? <button type="button" className="revision-clear" onClick={() => {
          changeSearch('')
          tools.current?.querySelector('input')?.focus()
        }} aria-label={ui('Clear search')}><WorkspaceIcon name="close" /></button> : <kbd aria-hidden="true">/</kbd>}
        <button ref={refresh} type="button" className="revision-refresh" aria-disabled={loading} onClick={loading ? undefined : reload}
          aria-label={ui('Refresh assignments')} title={ui('Refresh assignments')}><WorkspaceIcon name="reload" /></button>
      </div>
    </div>
    {error ? <FeedbackState kind="error" title={ui('Assignments unavailable')} message={ui(error)}
        action={{ label: ui('Refresh assignments'), onClick: () => { refresh.current?.focus(); reload() } }} />
      : !rows ? <FeedbackState kind="loading" title={ui('Loading assignments')} message={ui('Checking revisions and approval status…')} />
      : items.length ? <PagedResults page={page} pages={pages} setPage={page => setFilters({ ...filters, page })}
      numberedRange={ui(range) + ' ' + ui(results.length === 1 ? 'revision' : 'revisions')}>
      <DataTable rows={items} getRowKey={row => row.revision_id} columns={[
        { key: 'title', className: 'revision-title', label: ui('Assignment title'), render: row =>
          <Link to={'?revision=' + row.revision_id} state={{ listKey }} aria-label={label(row)}>
            <WorkspaceIcon name="file" /><span>{row.title}</span>
          </Link> },
        { key: 'version', className: 'revision-number', label: ui('Revision'), render: row =>
          <>v{row.version}<span aria-hidden="true">·</span><code>{row.revision_id.slice(-6)}</code></> },
        { key: 'status', className: 'revision-status', label: ui('Test status'), render: row =>
          <span className={row.approved ? 'approved' : 'draft'}>
            <WorkspaceIcon name={row.approved ? 'checked' : 'draft'} />{ui(row.approved ? 'Approved' : 'Draft')}
          </span> },
        { key: 'details', className: 'revision-details', label: ui('Review'), render: row =>
          <Link to={'?revision=' + row.revision_id + '&view=details'} state={{ listKey }}
            aria-label={ui('View details') + ' · ' + label(row)}>
            {ui('View details')}<WorkspaceIcon name="right" />
          </Link> },
      ]} />
    </PagedResults> : !rows.length
      ? <FeedbackState kind="empty" title={ui('No assignments yet')} message={ui('Create a draft to get started.')} />
      : <FeedbackState kind="empty" title={ui('No matching assignments')} message={ui('Try a different title or filter.')}
          action={{ label: ui('Clear filters'), onClick: clear }} />}
  </section>
}
