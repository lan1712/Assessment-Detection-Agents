import { useState } from 'react'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import type { AssignmentSummary } from '../assignments/assignment.types.ts'
import { assignmentTone } from '../lecturerPresentation.ts'

type Choice = Pick<AssignmentSummary, 'id' | 'title'> & Partial<AssignmentSummary>

function normalize(value: string) {
  return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
}

export function searchAssignments(items: Choice[], query: string) {
  const term = normalize(query)
  return term ? items.filter(item => normalize(item.title).includes(term)) : items
}

export function AssignmentBrowser({ items, selected, onSelect }: {
  items: Choice[]; selected?: Choice; onSelect: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  if (selected) return <div className="assignment-selection">
    <button className="text-link" type="button" onClick={() => onSelect('')}>← All assignments</button>
    <strong>{selected.title}</strong>
  </div>
  if (!items.length) return <FeedbackState kind="empty" title="No assignments" message="Open an assignment first." />

  const matches = searchAssignments(items, query)
  return <Panel title="Assignments" className="assignment-browser" action={
    <label className="search-field">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" />
      </svg>
      <input type="search" aria-label="Search assignments" placeholder="Search assignments" value={query}
        onChange={event => setQuery(event.target.value)} />
    </label>
  }>
    <p className="assignment-count" role="status">{matches.length} of {items.length} assignments</p>
    {!matches.length && <FeedbackState kind="empty" title="No matching assignments" message="Try another title."
      action={{ label: 'Clear search', onClick: () => setQuery('') }} />}
    {matches.map(item => {
      const deadline = item.deadline_at ? new Date(item.deadline_at) : null
      return <button key={item.id} type="button" className="assignment-choice" onClick={() => onSelect(item.id)}>
        <span>
          <strong>{item.title}</strong>
          <small>{item.language === 'cpp' ? 'C++' : item.language === 'python' ? 'Python' : 'Mock data'}
            {deadline && Number.isFinite(deadline.getTime()) && ' · Due ' + deadline.toLocaleString()}
          </small>
        </span>
        {item.status && <StatusBadge tone={assignmentTone(item.status)}>{item.status[0] + item.status.slice(1).toLowerCase()}</StatusBadge>}
        <span aria-hidden="true">→</span>
      </button>
    })}
  </Panel>
}
