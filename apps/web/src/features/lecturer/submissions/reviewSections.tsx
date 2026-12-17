import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { Panel } from '../../../shared/components/Panel.tsx'
import { LockedPublication } from './PublishForm.tsx'
import { VivaQuestions } from './components/VivaQuestions.tsx'

export function useReviewSection(ready: boolean) {
  const { hash } = useLocation()
  useEffect(() => {
    if (!ready || !['#similarity', '#viva', '#jobs', '#grading'].includes(hash)) return
    const target = document.getElementById(hash.slice(1))
    target?.focus({ preventScroll: true })
    target?.scrollIntoView()
  }, [ready, hash])
}

export function UnavailableReview({ message }: { message: string }) {
  return <div className="review-grid">
    <section className="review-main-column">
      <Panel title="Similarity"><p className="body-copy">{message}</p></Panel>
      <Panel title="AI assessment"><p className="body-copy">{message}</p></Panel>
    </section>
    <aside className="review-side-column">
      <LockedPublication message={message} />
      <VivaQuestions questions={[]} emptyMessage={message} />
    </aside>
  </div>
}
