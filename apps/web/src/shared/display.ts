import { dateInput } from './timeZone.ts'

// Keep the submitted hundredths intact; display formatting never feeds a review request.
export function formatScore(value: string | number | null | undefined): string {
  const text = String(value ?? '').trim()
  if (!/^(?:[0-9]|10)(?:\.\d{1,2})?$/.test(text) || Number(text) > 10) return '—'
  return Number(text).toFixed(2)
}

export function formatDateTime(value: string | number | Date, includeSeconds = false, zone?: string): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return 'Unavailable'
  const wall = dateInput(date, zone)
  const [year, month, day] = wall.slice(0, 10).split('-')
  return [day, month, year].join('/') + ' ' + wall.slice(11, includeSeconds ? 19 : 16)
}
