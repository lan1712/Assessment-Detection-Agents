import { useSyncExternalStore } from 'react'

const phone = '(max-width: 760px)'
function watchWidth(update: () => void) {
  const media = window.matchMedia?.(phone)
  media?.addEventListener('change', update)
  return () => media?.removeEventListener('change', update)
}

export function usePhoneLayout() {
  return useSyncExternalStore(watchWidth, () => window.matchMedia?.(phone).matches ?? false, () => false)
}
