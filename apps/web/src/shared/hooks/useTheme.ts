import { useState } from 'react'

export function useTheme() {
  const [isDark, setIsDark] = useState(() => {
    try { return localStorage.getItem('codentity:theme') === 'dark' } catch { return false }
  })
  function toggleTheme() {
    setIsDark(!isDark)
    try { localStorage.setItem('codentity:theme', isDark ? 'light' : 'dark') } catch { /* In-memory only. */ }
  }
  return { isDark, toggleTheme }
}
