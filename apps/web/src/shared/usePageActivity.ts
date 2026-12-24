import { useSyncExternalStore } from 'react'

function activity() {
  if (document.hidden) return 'hidden'
  return navigator.onLine ? 'active' : 'offline'
}

function subscribe(update: () => void) {
  document.addEventListener('visibilitychange', update)
  window.addEventListener('online', update)
  window.addEventListener('offline', update)
  return () => {
    document.removeEventListener('visibilitychange', update)
    window.removeEventListener('online', update)
    window.removeEventListener('offline', update)
  }
}

export function usePageActivity() {
  return useSyncExternalStore(subscribe, activity, () => 'active' as const)
}
