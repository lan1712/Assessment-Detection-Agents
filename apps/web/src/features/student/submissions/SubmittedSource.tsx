import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
﻿import { useState } from 'react'
import { getSource } from '../../../shared/api/source.ts'
import { useAuth } from '../../auth/useAuth.ts'
import { SourceText } from './SourcePreview.tsx'

export function SubmittedSource({ assignment, submission }: { assignment: string; submission: string }) {
  const { ui } = useLanguage()
  const { accessToken, mode } = useAuth()
  const [text, setText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!accessToken || mode !== 'api') return null

  async function show(token: string) {
    if (text !== null) {
      setText(null)
      return
    }
    setBusy(true)
    setFailed(false)
    try {
      const source = await getSource(token, assignment, submission)
      setText(source.source_code)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="preview-section">
      <button type="button" className="button button-secondary" disabled={busy}
        aria-expanded={text !== null} onClick={() => show(accessToken)}>
        {busy ? ui('Loading source…') : text === null ? ui('View submitted source') : ui('Hide source')}
      </button>
      {failed && <p role="alert" className="field-error">{ui('Could not load your source. Try again.')}</p>}
      {text !== null && <SourceText text={text} />}
    </section>
  )
}
