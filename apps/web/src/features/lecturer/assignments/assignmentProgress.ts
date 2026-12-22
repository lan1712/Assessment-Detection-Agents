import type { GradebookRow } from '../lecturer.types.ts'
import { validScore } from '../submissions/review.api.ts'

export function summarize(rows: GradebookRow[]) {
  return {
    total: rows.length,
    scanned: rows.filter(row => ['Low', 'Medium', 'High'].includes(row.risk)).length,
    assessed: rows.filter(row => validScore(row.aiScore)).length,
    review: rows.filter(row => row.publication === 'Pending review').length,
    waiting: rows.filter(row => row.publication === 'Unpublished' && !row.blocked).length,
    published: rows.filter(row => row.publication === 'Published').length,
    blocked: rows.filter(row => row.blocked).length,
  }
}

export function countdown(deadline: string | null, now: number) {
  if (!deadline) return 'No deadline set'
  const remaining = Date.parse(deadline) - now
  if (!Number.isFinite(remaining)) return 'Deadline unavailable'
  if (remaining <= 0) return 'Deadline reached'
  if (remaining < 60000) return 'Less than a minute left'
  const minutes = Math.floor(remaining / 60000)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor(minutes / 60) % 24
  return (days ? days + 'd ' : '') + (days || hours ? hours + 'h ' : '') + minutes % 60 + 'm left'
}
