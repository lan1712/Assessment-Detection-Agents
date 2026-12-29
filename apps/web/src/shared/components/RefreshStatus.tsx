import { useLanguage } from '../../i18n/LanguageProvider.tsx'
import type { PollState } from '../polling.ts'

type Props = {
  state: PollState
  delay: number | null
  refresh: () => void
  label?: string
  compact?: boolean
}

export function RefreshStatus({ state, delay, refresh, label = 'Refresh', compact }: Props) {
  const { ui } = useLanguage()
  const notice = state === 'offline' ? 'Updates paused while offline.'
    : state === 'paused' ? 'Could not update. Showing last known data. Refresh to retry.'
    : state === 'stale' ? 'Showing last known data. Retrying automatically.'
    : delay && !compact ? 'Updates every ' + delay / 1000 + 's' : ''
  return <span className="refresh-status">
    {notice && <span className="table-subtext" role={state === 'paused' ? 'status' : undefined}>{ui(notice)}</span>}
    <button type="button" className={compact ? 'text-link' : 'button button-secondary'}
      disabled={state === 'refreshing' || state === 'offline'} onClick={refresh}>
      {state === 'refreshing' ? ui('Updating…') : ui(label)}
    </button>
  </span>
}
