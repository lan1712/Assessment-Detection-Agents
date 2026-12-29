import { useLanguage } from '../../i18n/LanguageProvider.tsx'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import './confirmation.css'

type Question = {
  title: string
  message: string
  action: string
  danger?: boolean
  preview?: string
  accept: () => void
}

export function Confirmation({ title, message, action, danger, preview, accept, cancel }: Question & { cancel: () => void }) {
  const { ui } = useLanguage()
  const ref = useRef<HTMLDialogElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const decided = useRef(false)
  const heading = useId()
  const description = useId()
  useLayoutEffect(() => {
    const dialog = ref.current!
    const trigger = document.activeElement
    dialog.showModal()
    cancelButton.current?.focus({ preventScroll: true })
    return () => {
      dialog.close()
      if (trigger instanceof window.HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])

  function decide(next: () => void) {
    if (decided.current) return
    decided.current = true
    next()
  }

  return <dialog className="confirmation" ref={ref} aria-labelledby={heading} aria-describedby={description}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); decide(cancel) }}>
    <h2 id={heading}>{ui(title)}</h2>
    <p id={description}>{ui(message)}</p>
    {preview && <pre tabIndex={0}>{preview}</pre>}
    <div className="confirmation-actions">
      <button type="button" ref={cancelButton} className="button button-secondary" onClick={() => decide(cancel)}>{ui('Cancel')}</button>
      <button type="button" className={'button ' + (danger ? 'button-danger' : 'button-primary')}
        onClick={() => decide(accept)}>{ui(action)}</button>
    </div>
  </dialog>
}

// A decision applies only to the draft or test set the user actually reviewed.
export function useConfirmation(scope: unknown) {
  const { key } = useLocation()
  const [pending, setPending] = useState<{ scope: unknown; key: string; question: Question }>()
  const valid = pending && pending.scope === scope && pending.key === key
  if (pending && !valid) setPending(undefined)
  const ask = (question: Question) => setPending({ scope, key, question })
  const cancel = () => setPending(undefined)
  const dialog = valid && <Confirmation {...pending.question} cancel={cancel}
    accept={() => { cancel(); pending.question.accept() }} />
  return { ask, dialog }
}
