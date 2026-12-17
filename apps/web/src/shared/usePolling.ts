import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { startPolling, type PollState } from './polling.ts'

export function usePolling<T>(
  token: string | null | undefined,
  scope: string | undefined,
  delay: number | null,
  read: (signal: AbortSignal) => Promise<T>,
  accept: (data: T) => void,
) {
  const [state, setState] = useState<PollState>('idle')
  const controller = useRef<ReturnType<typeof startPolling> | null>(null)
  const latestRead = useEffectEvent(read)
  const latestAccept = useEffectEvent(accept)

  useLayoutEffect(() => {
    setState('idle')
    if (!token || !scope) return
    const loop = startPolling(delay, latestRead, latestAccept, setState)
    controller.current = loop
    return () => {
      loop.stop()
      controller.current = null
    }
  }, [token, scope, delay])

  return { state, delay, refresh: () => controller.current?.refresh() }
}
