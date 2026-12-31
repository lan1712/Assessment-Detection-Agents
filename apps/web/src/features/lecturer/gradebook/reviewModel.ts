import type { GradebookRow, Pair, Review, Similarity, Source, VivaQuestion } from '../../../shared/api/v2/types.ts'
import { validRange } from '../similarity.ts'

export type Evidence = { source?: Source; scan?: Similarity; viva?: VivaQuestion[]; rows: GradebookRow[] }
export type Draft = { adjust: boolean; confirmed: boolean; feedback: string; score: string; reason: string }

// Store only the fields needed to match the next gradebook read, never the draft or feedback.
export type ReviewReceipt = Pick<GradebookRow, 'submission_id' | 'student_id' | 'revision'> & (
  | { action: 'hold' | 'release' | 'regrade' | 'revoke' }
  | { action: 'publish' | 'correct'; score: number; method: 'KEEP' | 'ADJUST' }
)

export function reviewMessage(receipt: ReviewReceipt, row?: GradebookRow) {
  if (!row || receipt.submission_id !== row.submission_id || receipt.student_id !== row.student_id ||
      receipt.revision !== row.revision) return
  switch (receipt.action) {
    case 'hold':
      if (row.held && row.status === 'HELD') return 'Score held.'
      return
    case 'release':
      if (!row.held && ['PENDING_REVIEW', 'MEET_LECTURER', 'WAITING_DEADLINE', 'GRADING'].includes(row.status))
        return 'Hold released.'
      return
    case 'revoke':
    case 'regrade':
      if (row.held || row.status !== 'PENDING_REVIEW') return
      return receipt.action === 'revoke' ? 'Score revoked. Returned to pending review.' : 'Regraded. The score is pending review.'
    case 'publish':
    case 'correct':
      if (row.held || row.status !== 'PUBLISHED' || row.final_score !== receipt.score ||
          (row.publication_method && row.publication_method !== receipt.method)) return
      return receipt.action === 'correct' ? 'Published score updated.' : 'Score published.'
  }
}

export function comparison(row: GradebookRow, pair: Pair, rows: GradebookRow[]) {
  const left = pair.left_id === row.submission_id
  if ((!left && pair.right_id !== row.submission_id) || pair.left_id === pair.right_id) return
  const peer = rows.find(r => r.submission_id === (left ? pair.right_id : pair.left_id))
  if (!peer || peer.language !== row.language || peer.student_id === row.student_id) return
  return { peer, own: left ? pair.left_lines : pair.right_lines, other: left ? pair.right_lines : pair.left_lines }
}

export type PeerMatch = NonNullable<ReturnType<typeof comparison>> & { percent: number }

// Orient once before grouping. A reversed duplicate can have different ranges.
// Publication validation still checks the original scan, including rejected pairs.
export function peerMatches(row: GradebookRow, pairs: Pair[], rows: GradebookRow[]) {
  const unique = new Map<string, PeerMatch>()
  for (const pair of pairs) {
    const item = comparison(row, pair, rows)
    if (!item) continue
    const id = item.peer.submission_id
    const previous = unique.get(id)
    if (!previous || previous.percent < pair.percent) unique.set(id, { ...item, percent: pair.percent })
  }
  return [...unique.values()]
}

export const lineCount = (source: Source) => source.source_code.replace(/\n$/, '').split(/\r?\n/).length

export function canHold(row: GradebookRow, previouslyPublished = false) {
  return !previouslyPublished && !row.can_regrade && row.proposed_score !== undefined && !row.publication_method &&
    ['PENDING_REVIEW', 'MEET_LECTURER', 'WAITING_DEADLINE', 'HELD'].includes(row.status)
}

export function publishBlock(row: GradebookRow, { source, scan, viva, rows }: Evidence, confirmed: boolean, correcting = false) {
  if (row.status === 'PUBLISHED' && !correcting) return 'This score is already published.'
  if (row.held || row.status === 'HELD') return 'Release the hold before publishing.'
  if (row.status === 'WAITING_DEADLINE') return 'Waiting for the publication deadline.'
  if (!['PENDING_REVIEW', 'MEET_LECTURER', 'PUBLISHED'].includes(row.status) || row.proposed_score === undefined || row.blocker_code)
    return 'The assessment is not ready for review.'
  if (!source || source.language !== row.language || !scan) return 'Source or similarity evidence is missing.'
  const solo = scan.availability === 'UNAVAILABLE' && scan.reason === 'NO_PEER' &&
    row.reason === 'NO_PEER' && row.risk === null && !rows.some(r => r.language === row.language && r.submission_id !== row.submission_id)
  const count = lineCount(source)
  if (!solo && (scan.availability !== 'AVAILABLE' || !row.risk || row.reason ||
      !scan.pairs.length || scan.pairs.some(pair => {
        const match = comparison(row, pair, rows)
        return !match || !match.own.every(range => validRange(range, count))
      }))) return 'Complete similarity evidence is required.'
  if (row.risk === 'high' || row.status === 'MEET_LECTURER') {
    if (!viva || viva.length < 2 || viva.length > 3 || viva.some(q =>
      !q.question.trim() || !q.expected_answer.trim() || !q.evidence_lines.length ||
      !q.evidence_lines.every(range => validRange(range, count)))) return 'Valid Viva questions and source references are required.'
    if (!confirmed) return 'Confirm the oral review before publishing.'
  }
  return ''
}

function privateReason(value: string) {
  const reason = value.trim()
  if (!reason || reason.length > 1500) throw new Error('Enter a private reason (up to 1,500 characters).')
  return reason
}

export function revokeBody(row: GradebookRow, reason: string): Review {
  if (row.status !== 'PUBLISHED') throw new Error('Only published scores can be revoked.')
  return { decision: 'REVOKE', revision: row.revision, private_reason: privateReason(reason) }
}

export function reviewBody(row: GradebookRow, draft: Draft): Review {
  if (row.status === 'PUBLISHED' && !draft.adjust) throw new Error('Choose Adjust to change a published score.')
  if ((row.risk === 'high' || row.status === 'MEET_LECTURER') && !draft.confirmed)
    throw new Error('Confirm the oral review before publishing.')
  const feedback = draft.feedback.trim()
  if (feedback.length > 1500) throw new Error('Feedback exceeds 1,500 characters.')
  const common = { revision: row.revision, viva_confirmed: draft.confirmed, ...(feedback && { teacher_feedback: feedback }) }
  if (!draft.adjust) return { ...common, decision: 'KEEP' }
  const score = draft.score.trim()
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(score) || Number(score) > 10)
    throw new Error('Enter a score from 0 to 10 with up to two decimal places.')
  return { ...common, decision: 'ADJUST', final_score: Number(score), private_reason: privateReason(draft.reason) }
}
