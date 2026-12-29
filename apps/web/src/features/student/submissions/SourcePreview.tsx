import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
﻿import { useEffect, useState } from 'react'

import { readSource } from './readSource.ts'

export function SourceText({ text }: { text: string }) {
  const { ui } = useLanguage()
  const lines = text.split(/\r\n?|\n/)
  const numbers = lines.map((_, index) => index + 1).join('\n')
  return (
    <pre className="source-preview" tabIndex={0} aria-label={ui('Source preview')}>
      <span aria-hidden="true">{numbers}</span>
      <code>{text}</code>
    </pre>
  )
}

type Preview = { file: File; text: string | null }

export function useSourcePreview(file: File | null) {
  const [preview, setPreview] = useState<Preview | null>(null)
  useEffect(() => {
    if (!file) return
    let active = true
    void readSource(file).then(text => {
      if (active) setPreview({ file, text })
    }).catch(() => {
      if (active) setPreview({ file, text: null })
    })
    return () => { active = false }
  }, [file])
  return preview?.file === file ? preview.text : undefined
}

export function SourcePreview({ text }: { text: string | null | undefined }) {
  const { ui } = useLanguage()
  return (
    <section className="preview-section">
      <h3>{ui('Source preview')}</h3>
      {text === undefined ? <p role="status">{ui('Reading file…')}</p>
        : text === null ? <p role="alert" className="field-error">{ui('Cannot submit this file. Save it as UTF-8 text and select it again.')}</p>
          : <SourceText text={text} />}
    </section>
  )
}
