import { ClassModal } from '../../classes/ClassModal.tsx'
import { useEffect, useState } from 'react'
import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { AssignmentSearch, pageOf } from '../../../shared/assignmentSearch.tsx'
import type { LineRange, VivaQuestion } from '../../../shared/api/v2/types.ts'
import type { PeerMatch } from './reviewModel.ts'
import { Panel } from '../../../shared/components/Panel.tsx'

function lines(ranges: LineRange[]) {
  if (!ranges.length) return '—'
  return ranges.map(r => r.from_line === r.to_line ? r.from_line : r.from_line + '–' + r.to_line).join(', ')
}

export function PairList({ peers, active, choose, detailed }: {
  peers: PeerMatch[]; active: number
  choose: (index: number, order: number[]) => void; detailed: boolean
}) {
  const { ui, language } = useLanguage()
  const vi = language === 'vi'
  const [query, search] = useState('')
  const [min, threshold] = useState(0)
  const [ascending, sort] = useState(false)
  const [page, go] = useState(1)
  const term = query.trim().toLowerCase()
  const matches = peers.flatMap((item, i) => {
    if (item.percent < min || !item.peer.student_code.toLowerCase().includes(term)) return []
    return [{ ...item, i }]
  }).sort((a, b) => ascending ? a.percent - b.percent : b.percent - a.percent)
  const size = detailed ? 8 : 5
  const result = pageOf(matches, page, size)
  const position = matches.findIndex(item => item.i === active)
  useEffect(() => {
    if (position >= 0) go(Math.floor(position / size) + 1)
  }, [active, size])
  const compare = vi ? 'So sánh' : 'Compare'
  return <>
    <div className="gb-tools">
      <AssignmentSearch label="Student code" placeholder="Search by student code" value={query}
        onChange={value => { search(value); go(1) }} />
      {detailed && <select className="submission-status" aria-label={ui('Similarity')} value={min}
        onChange={e => { threshold(Number(e.target.value)); go(1) }}>
        <option value={0}>{vi ? 'Mọi tỷ lệ' : 'Any similarity'}</option>
        {[40, 60, 80].map(n => <option key={n} value={n}>≥ {n}%</option>)}
      </select>}
    </div>
    <div className="gb-pairs">
      <div className="gb-pair gb-columns">
        <span>{ui('Compared with')}</span>
        <button type="button" className="text-link" onClick={() => { sort(!ascending); go(1) }}>
          {ui('Similarity')} {ascending ? '↑' : '↓'}
        </button>
        <span>{vi ? 'Dòng tương đồng' : 'Matched lines'}</span>
      </div>
      {result.items.map(({ peer, i, percent, own, other }) =>
        <div key={peer.submission_id} className={'gb-pair' + (active === i ? ' selected' : '')}>
          <strong>{peer.student_code}<small>{peer.language === 'cpp' ? 'C++' : 'Python'}</small></strong>
          <b>{percent}%</b>
          <span>{lines(own)}{detailed && <> ↔ {lines(other)}</>}</span>
          <button type="button" className="text-link" data-compare={i}
            aria-label={compare + ' ' + peer.student_code} onClick={() => choose(i, matches.map(item => item.i))}>{compare} →</button>
        </div>)}
    </div>
    {!matches.length && <p role="status">{vi ? 'Không tìm thấy cặp phù hợp.' : 'No matching pairs.'}</p>}
    {result.pages > 1 && <div className="gb-pages">
      <button type="button" className="button button-secondary" disabled={result.page === 1}
        aria-label={ui('Previous page')} onClick={() => go(result.page - 1)}>‹</button>
      <span role="status">{result.page} / {result.pages}</span>
      <button type="button" className="button button-secondary" disabled={result.page === result.pages}
        aria-label={ui('Next page')} onClick={() => go(result.page + 1)}>›</button>
    </div>}
  </>
}

export function OralQuestions({ questions, index, select, confirmed, confirm, disabled }: {
  questions: VivaQuestion[]; index: number; select: (i: number) => void
  confirmed: boolean; confirm: (checked: boolean) => void; disabled: boolean
}) {
  const { language, ui } = useLanguage()
  const vi = language === 'vi'
  const [checked, check] = useState(confirmed)
  const [asking, ask] = useState(false)
  const title = vi ? 'Xác nhận vấn đáp' : 'Confirm Viva'
  return <Panel title={ui('Viva questions')} description={ui('Lecturer only · Sample questions and expected answers for the oral review.')}>
    {questions.map((q, i) => <div key={i} className="v2-question">
      <button type="button" aria-pressed={index === i} onClick={() => select(i)}>
        {i + 1}. {q.question}
        <small>{ui('Source lines:')} {lines(q.evidence_lines)}</small>
      </button>
      <details onToggle={e => { if (e.currentTarget.open) select(i) }}
        ref={node => { if (node && i !== index) node.open = false }}>
        <summary>{ui('Expected answer:')}</summary>
        {index === i && <p>{q.expected_answer}</p>}
      </details>
    </div>)}
    <label className="gb-check"><input type="checkbox" checked={checked} disabled={disabled}
      onChange={e => { check(e.target.checked); if (!e.target.checked) confirm(false) }} /> {ui('I completed the oral Viva with this student')}</label>
    {!confirmed && <button type="button" className="button button-primary" disabled={disabled || !checked}
      onClick={() => ask(true)}>{title}</button>}
    {confirmed && <strong role="status">{vi ? 'Đã xác nhận vấn đáp' : 'Viva confirmed'} ✓</strong>}
    {asking && <ClassModal title={title} close={() => ask(false)}>
      <p>{vi ? 'Thao tác này chưa công bố điểm.' : 'This does not publish the score.'}</p>
      <div className="class-dialog-actions">
        <button type="button" data-initial className="button button-secondary" onClick={() => ask(false)}>{ui('Cancel')}</button>
        <button type="button" data-viva-confirm className="button button-primary" disabled={!checked || disabled}
          onClick={() => { confirm(true); ask(false) }}>{ui('Confirm')}</button>
      </div>
    </ClassModal>}
    <small className="gb-confirm-note">{vi ? 'Xác nhận được gửi cùng quyết định điểm.' : 'Confirmation is submitted with the grading decision.'}</small>
  </Panel>
}
