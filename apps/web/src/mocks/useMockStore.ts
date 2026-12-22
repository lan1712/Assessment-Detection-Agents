import { useEffect, useState } from 'react'
import { migrateDemo, migrateRooms, watchStore, withStoreLock } from './sharedStore.ts'

export function useMockStore() {
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    const refresh = () => { if (active) setRevision(n => n < 0 ? n : n + 1) }
    const stop = watchStore(refresh)
    void withStoreLock(() => {
      migrateRooms(localStorage, sessionStorage)
      migrateDemo(localStorage, sessionStorage)
    }).then(refresh, () => { if (active) setRevision(-1) })
    return () => { active = false; stop() }
  }, [])
  return revision
}

export function useScheduleClock(enabled = true) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!enabled) return
    const tick = () => setNow(Date.now())
    const timer = window.setInterval(tick, 1000)
    window.addEventListener('focus', tick)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', tick) }
  }, [enabled])
  return now
}
