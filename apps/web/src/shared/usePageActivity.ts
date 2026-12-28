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

// A running submission check can pause between polls without repeating its POST.
export function waitForActivePage(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(signal.reason)
  if (activity() === 'active') return Promise.resolve()
  return new Promise((resolve, reject) => {
    const unsubscribe = subscribe(() => {
      if (activity() !== 'active') return
      unsubscribe()
      signal.removeEventListener('abort', cancel)
      resolve()
    })
    function cancel() {
      unsubscribe()
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}

export function usePageActivity() {
  return useSyncExternalStore(subscribe, activity, () => 'active' as const)
}
