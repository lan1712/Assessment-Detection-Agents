export type StatusTone = 'positive' | 'pending' | 'danger' | 'info' | 'neutral'
export function StatusBadge({ children, tone = 'neutral' }: { children: string; tone?: StatusTone }) {
  return <span className={`status-badge tone-${tone}`}>{children}</span>
}
