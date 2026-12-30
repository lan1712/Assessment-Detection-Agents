import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { deviceZone } from '../shared/timeZone.ts'
import { formatDateTime } from '../shared/display.ts'

const key = 'codentity:time-zone'

function readPreference() {
  try {
    const value = window.localStorage.getItem(key)
    if (value && value !== 'auto') {
      new Intl.DateTimeFormat('en', { timeZone: value })
      return value
    }
  } catch { /* Storage unavailable or unsupported zone. */ }
  return 'auto'
}

const initialZone = deviceZone()
const TimeZoneContext = createContext({
  preference: 'auto', zone: initialZone, automaticZone: initialZone, zoneSaved: true,
  setZone: (_value: string) => {},
  formatDateTime,
})

export function TimeZoneProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState(readPreference)
  const [zoneSaved, setSaved] = useState(true)
  const [automaticZone, setAutomaticZone] = useState(deviceZone)
  useEffect(() => {
    const refresh = () => setAutomaticZone(deviceZone())
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  const zone = preference === 'auto' ? automaticZone : preference
  const value = useMemo(() => ({
    preference, zone, automaticZone, zoneSaved,
    setZone(next: string) {
      if (next === 'auto') setAutomaticZone(deviceZone())
      setPreference(next)
      try {
        window.localStorage.setItem(key, next)
        setSaved(true)
      } catch { setSaved(false) }
    },
    formatDateTime(input: string | number | Date, seconds = false) {
      return formatDateTime(input, seconds, zone)
    },
  }), [preference, zone, automaticZone, zoneSaved])
  return <TimeZoneContext.Provider value={value}>{children}</TimeZoneContext.Provider>
}

export function useTimeZone() {
  return useContext(TimeZoneContext)
}
