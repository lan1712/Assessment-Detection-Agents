import type { Receipt } from './languages.ts'
import { lecturerRows } from './gradebook.ts'
import { change, worker, type Action } from './publication.ts'

export function runDue(data: Parameters<typeof lecturerRows>[0], receipts: Receipt[], owner: string, now: number) {
  const owned = lecturerRows(data, receipts, owner)
  const deadlines = new Map(owned.rows.filter(row => row.status !== 'FAILED' && row.assessment)
    .map(row => [row.assessment, row.deadline]))
  let count = 0
  for (const receipt of receipts) {
    const a = receipt.assessment
    if (!a || !deadlines.has(a)) continue
    const next = worker(a, deadlines.get(a), now)
    if (next === a) continue
    receipt.assessment = next
    if (++count === 50) break
  }
  return count
}

export function updateReceipt(data: Parameters<typeof lecturerRows>[0], receipts: Receipt[], owner: string,
  delivery: string, student: string, revision: number, action: Action | { type: 'SIMULATE_DEADLINE'; deadline: string }) {
  const row = lecturerRows(data, receipts, owner).rows.find(r => r.delivery === delivery && r.student_code === student)
  const receipt = receipts.find(r => r.assignmentId === delivery && r.student === student)
  if (!row || !receipt || row.status === 'FAILED') throw new Error('Submission unavailable.')
  const current = receipt.assessment
  if ((current?.revision ?? 0) !== revision) throw new Error('Result changed. Reopen the review.')
  if (action.type === 'SIMULATE_DEADLINE') {
    if (!current || action.deadline !== row.deadline) throw new Error('Schedule changed. Reopen the review.')
    const next = worker(current, row.deadline, Date.parse(action.deadline))
    if (next === current) throw new Error('Not eligible for automatic publication.')
    receipt.assessment = next
  } else receipt.assessment = change(current, action)
}
