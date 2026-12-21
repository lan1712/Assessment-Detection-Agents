// Keep the submitted hundredths intact; display formatting never feeds a review request.
export function formatScore(value: string | number | null | undefined): string {
  const text = String(value ?? '').trim()
  if (!/^(?:[0-9]|10)(?:\.\d{1,2})?$/.test(text) || Number(text) > 10) return '—'
  return Number(text).toFixed(2)
}

export function formatDateTime(value: string | number | Date, includeSeconds = false): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return 'Unavailable'
  const two = (n: number) => String(n).padStart(2, '0')
  return `${two(date.getDate())}/${two(date.getMonth() + 1)}/${date.getFullYear()} ${two(date.getHours())}:${two(date.getMinutes())}${includeSeconds ? ':' + two(date.getSeconds()) : ''}`
}
