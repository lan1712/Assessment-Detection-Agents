import { useEffect, useState } from 'react'

export async function readSource(file: File) {
  const bytes = await file.arrayBuffer()
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

export function SourceText({ text }: { text: string }) {
  const lines = text.split(/\r\n?|\n/)
  const numbers = lines.map((_, index) => index + 1).join('\n')
  return (
    <pre className="source-preview" tabIndex={0} aria-label="Source preview">
      <span aria-hidden="true">{numbers}</span>
      <code>{text}</code>
    </pre>
  )
}

type Preview = { file: File; text: string | null }

export function SourcePreview({ file }: { file: File }) {
  const [preview, setPreview] = useState<Preview | null>(null)
  useEffect(() => {
    let active = true
    void readSource(file).then(text => {
      if (active) setPreview({ file, text })
    }).catch(() => {
      if (active) setPreview({ file, text: null })
    })
    return () => { active = false }
  }, [file])

  return (
    <section className="preview-section">
      <h3>Source preview</h3>
      {preview?.file !== file ? <p role="status">Reading file…</p>
        : preview.text === null ? <p role="alert" className="field-error">Preview unavailable. Check that the file is readable UTF-8 text.</p>
          : <SourceText text={preview.text} />}
    </section>
  )
}
