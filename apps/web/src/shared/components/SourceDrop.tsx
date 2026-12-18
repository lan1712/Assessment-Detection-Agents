import { useState } from 'react'
import './source-upload.css'

type SourceDropProps = {
  id: string
  title: string
  hint: string
  accept: string
  multiple?: boolean
  disabled?: boolean
  onFiles: (files: File[]) => void
}

export function SourceDrop({ id, title, hint, accept, multiple, disabled, onFiles }: SourceDropProps) {
  const [dragging, setDragging] = useState(false)
  return (
    <label
      className={dragging ? 'file-drop is-dragging' : 'file-drop'}
      htmlFor={id}
      onDragOver={event => {
        event.preventDefault()
        if (!disabled) setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={event => {
        event.preventDefault()
        setDragging(false)
        const files = Array.from(event.dataTransfer.files)
        if (!disabled && files.length) onFiles(files)
      }}
    >
      <span aria-hidden="true" className="upload-icon">↑</span>
      <strong>{title}</strong>
      <span>{hint}</span>
      <input
        type="file" id={id} accept={accept} multiple={multiple} disabled={disabled}
        onChange={event => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          if (files.length) onFiles(files)
        }}
      />
    </label>
  )
}
