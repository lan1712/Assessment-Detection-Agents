import { createElement, useContext, useEffect, useLayoutEffect } from 'react'
import { useBlocker } from 'react-router'
import { LeaveWarning } from '../../layouts/AppShell.tsx'
import { Confirmation } from '../components/Confirmation.tsx'

export function useLeaveWarning(message: string, logoutMessage = message, blockWhileSaving = false) {
  const setWarning = useContext(LeaveWarning)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => Boolean(message) &&
    currentLocation.pathname !== nextLocation.pathname && !nextLocation.state?.signedOut)

  // Do not replay an old navigation when a save finishes or a draft is cleared.
  useLayoutEffect(() => {
    if (blocker.state === 'blocked' && (blockWhileSaving || !message)) blocker.reset()
  }, [blocker, blockWhileSaving, message])

  const preventLogout = blockWhileSaving || blocker.state === 'blocked'
  useLayoutEffect(() => {
    if (!message) return
    setWarning({ message: logoutMessage, busy: preventLogout })
    return () => setWarning(undefined)
  }, [message, logoutMessage, preventLogout, setWarning])

  useEffect(() => {
    if (!message) return
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [message])

  if (blocker.state !== 'blocked' || blockWhileSaving || !message) return null
  return createElement(Confirmation, {
    key: blocker.location.key, title: 'Leave this page?', message, action: 'Leave page',
    cancel: blocker.reset, accept: blocker.proceed,
  })
}
