import { useState } from 'react'

export function useTheme() {
  const [isDark, setIsDark] = useState(false)
  return { isDark, toggleTheme: () => setIsDark((current) => !current) }
}
