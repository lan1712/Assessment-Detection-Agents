import { useEffect, useState } from 'react'

// A deadline is context for the status, not proof that a batch has run.
export function useBeforeDeadline(deadline?: string | null) {
  const end = Date.parse(deadline ?? '')
  const [, tick] = useState(0)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    function schedule() {
      const remaining = end - Date.now()
      if (remaining > 0) timer = setTimeout(schedule, Math.min(remaining, 2147483647))
      else tick(n => n + 1)
    }
    if (end > Date.now()) schedule()
    return () => clearTimeout(timer)
  }, [end])
  return end > Date.now()
}
