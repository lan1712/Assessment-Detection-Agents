import { useLanguage } from '../../i18n/LanguageProvider.tsx'
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { ClassIcon } from './ClassDirectory.tsx'

type Props = {
  title: string
  close: () => void
  busy?: boolean
  children: ReactNode
}

export function ClassModal({ title, close, busy = false, children }: Props) {
  const { ui } = useLanguage()
  const ref = useRef<HTMLDialogElement>(null)
  const label = useId()
  useLayoutEffect(() => {
    const element = ref.current!
    element.showModal()
    return () => element.close()
  }, [])
  useLayoutEffect(() => {
    const element = ref.current!
    element.scrollTop = 0
    element.querySelector<HTMLElement>('[data-initial], input:not(:disabled), select:not(:disabled)')?.focus()
  }, [title])
  return <dialog ref={ref} className="class-dialog class-modal" aria-labelledby={label}
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
      event.preventDefault()
      if (!busy) close()
    }}
    onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <header>
      <h2 id={label}>{title}</h2>
      <button type="button" disabled={busy} className="directory-icon" aria-label={ui('Close')} onClick={close}>
        <ClassIcon name="close" />
      </button>
    </header>
    {children}
  </dialog>
}
