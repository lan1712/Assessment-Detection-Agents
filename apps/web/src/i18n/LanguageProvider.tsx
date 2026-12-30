import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import { en } from './en.ts'
import { vi } from './vi.ts'
import { vietnamese } from './interface.vi.ts'

const english = (text: string) => text

const messages = { en, vi }
type Language = keyof typeof messages
type Key = keyof typeof en
const storageKey = 'codentity:language'

function readLanguage(): Language {
  try { return window.localStorage.getItem(storageKey) === 'vi' ? 'vi' : 'en' }
  catch { return 'en' }
}

const LanguageContext = createContext({
  language: 'en' as Language,
  languageSaved: true,
  setLanguage: (_language: Language) => {},
  t: (key: Key) => en[key],
  ui: english,
})

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(readLanguage)
  const [languageSaved, setSaved] = useState(true)
  useLayoutEffect(() => { document.documentElement.lang = language }, [language])

  function select(next: Language) {
    setLanguage(next)
    try {
      window.localStorage.setItem(storageKey, next)
      setSaved(true)
    } catch { setSaved(false) }
  }
  const t = (key: Key) => messages[language][key] ?? en[key]
  const ui = language === 'vi' ? vietnamese : english
  return <LanguageContext.Provider value={{ language, languageSaved, setLanguage: select, t, ui }}>{children}</LanguageContext.Provider>
}

export function useLanguage() {
  return useContext(LanguageContext)
}

export function LanguagePicker() {
  const { language, setLanguage, t } = useLanguage()
  return <label className="language-picker">
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <circle cx="12" cy="12" r="10" /><ellipse cx="12" cy="12" rx="4" ry="10" /><path d="M2 12h20" />
    </svg>
    <select aria-label={t('language')} value={language}
      onChange={event => setLanguage(event.target.value === 'vi' ? 'vi' : 'en')}>
      <option lang="en" value="en">English</option>
      <option lang="vi" value="vi">Tiếng Việt</option>
    </select>
  </label>
}
