import { useContext, useEffect } from 'react'
import { useBlocker } from 'react-router'
import { LeaveWarning } from '../../layouts/AppShell.tsx'

export function useLeaveWarning(message: string, logoutMessage = message, blockWhileSaving = false) {
  const setWarning = useContext(LeaveWarning)
  useBlocker(({ currentLocation, nextLocation }) => Boolean(message) &&
    currentLocation.pathname !== nextLocation.pathname && !nextLocation.state?.signedOut &&
    (blockWhileSaving || !window.confirm(message)))
  useEffect(() => {
    if (!message) return
    setWarning(logoutMessage)
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
      setWarning('')
    }
  }, [message, logoutMessage, setWarning])
}
