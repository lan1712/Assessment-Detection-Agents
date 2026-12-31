const clocks = new Map<string, Intl.DateTimeFormat>()

function clock(zone: string) {
  let formatter = clocks.get(zone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    })
    clocks.set(zone, formatter)
  }
  return formatter
}

export function deviceZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

export function dateInput(value: string | number | Date, zone = deviceZone()) {
  const parts = clock(zone).formatToParts(new Date(value))
  const part = (key: string) => parts.find(p => p.type === key)?.value
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}:${part('second')}`
}

function offsetMs(instant: number, zone: string) {
  const seconds = Math.floor(instant / 1000) * 1000
  return Date.parse(dateInput(seconds, zone) + 'Z') - seconds
}

// Absolute API timestamps are already unambiguous. A wall time can correspond
// to zero or two instants across a clock change. Never guess which one to send.
export function parseScheduleTime(value: string, zone: string) {
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(value)) return Date.parse(value)
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?$/.test(value)) return NaN
  const wall = Date.parse(value + 'Z')
  if (!Number.isFinite(wall) || !new Date(wall).toISOString().startsWith(value)) return NaN
  const day = 86400000
  const offsets = new Set([wall - day, wall, wall + day].map(time => offsetMs(time, zone)))
  const matches = [...offsets].filter(offset => offsetMs(wall - offset, zone) === offset)
  return matches.length === 1 ? wall - matches[0] : NaN
}
