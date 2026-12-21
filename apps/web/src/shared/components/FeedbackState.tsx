export function FeedbackState({ kind, title, message, action }: { kind: 'loading' | 'error' | 'empty'; title: string; message: string; action?: { label: string; onClick: () => void } }) {
  return <section className={`feedback-state feedback-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
    <span aria-hidden="true" className="feedback-mark">{kind === 'loading' ? '···' : kind === 'error' ? '!' : '—'}</span>
    <div>
      <h2>{title}</h2>
      <p>{message}</p>
      {kind === 'loading' && <div className="loading-lines" aria-hidden="true"><span /><span /></div>}
      {action && <button className="button button-secondary button-small" onClick={action.onClick} type="button">{action.label}</button>}
    </div>
  </section>
}
