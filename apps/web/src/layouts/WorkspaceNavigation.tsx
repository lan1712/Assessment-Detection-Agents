import { Link, matchPath, useLocation } from 'react-router'
import type { NavigationGroup } from '../app/navigation.ts'
import { isUuid } from '../shared/api/v2/response.ts'
import { useLanguage } from '../i18n/LanguageProvider.tsx'
import { WorkspaceIcon, type WorkspaceIconName } from '../shared/components/WorkspaceIcon.tsx'

const routeIcons: Record<string, WorkspaceIconName> = {
  '/student/dashboard': 'overview',
  '/student/assignments': 'tasks',
  '/student/classes': 'rooms',
  '/student/submit': 'send',
  '/student/results': 'book',
  '/lecturer': 'overview',
  '/lecturer/assignments': 'tasks',
  '/lecturer/assignments/new': 'plusbox',
  '/lecturer/classes': 'rooms',
  '/lecturer/deliveries': 'send',
  '/lecturer/gradebook': 'book',
  '/lecturer/similarity-viva': 'compare',
  '/lecturer/jobs': 'activity',
}

const deliveryList = '/lecturer/deliveries'
const assessment = new Set(['/lecturer/gradebook', '/lecturer/similarity-viva', '/lecturer/jobs'])

// Carry only validated list context, never the selected student, filter or review pane.
function scopedDestination(from: string, params: URLSearchParams, to: string) {
  const room = params.get('class')
  if (!isUuid(room) || (!assessment.has(from) && from !== deliveryList)) return to
  const scope = '?class=' + room
  if (to === deliveryList) return to + scope
  if (!assessment.has(to)) return to
  const delivery = params.get('delivery')
  return to + scope + (assessment.has(from) && isUuid(delivery) ? '&delivery=' + delivery : '')
}

export function WorkspaceNavigation({ groups, close }: { groups: NavigationGroup[]; close: () => void }) {
  const { ui } = useLanguage()
  const { pathname, search } = useLocation()
  const params = new URLSearchParams(search)
  const result = matchPath('/student/assignments/:id/result', pathname)
  const assignment = matchPath('/student/assignments/:id', pathname)
  const current = isUuid(result?.params.id) ? '/student/results'
    : isUuid(assignment?.params.id) ? '/student/assignments' : pathname

  return <nav className="sidebar-navigation" aria-label={ui('Main navigation')}>
    {groups.map(group => <section key={group.label} className="nav-group">
      <h2>{ui(group.label)}</h2>
      {group.items.map(item => {
        const active = current === item.to
        const label = ui(item.label)
        return <Link key={item.to} to={scopedDestination(pathname, params, item.to)} aria-label={label} aria-current={active ? 'page' : undefined}
          className={'nav-link' + (active ? ' is-active' : '')} onClick={close}>
          <WorkspaceIcon name={routeIcons[item.to]} />
          <span className="nav-label">{label}</span>
        </Link>
      })}
    </section>)}
  </nav>
}

export function SidebarControl({ compact, tablet, toggle }: {
  compact: boolean; tablet: boolean; toggle: () => void
}) {
  const { ui } = useLanguage()
  const label = ui(compact ? 'Expand sidebar' : 'Collapse sidebar')
  return <div className="sidebar-control">
    <button type="button" className="sidebar-toggle" aria-label={label}
      aria-controls={tablet ? 'workspace-menu' : 'workspace-navigation'} aria-haspopup={tablet ? 'dialog' : undefined}
      aria-expanded={tablet ? undefined : !compact} onClick={toggle}>
      <WorkspaceIcon name="fold" /><span className="nav-label">{label}</span>
    </button>
  </div>
}

export function SidebarArt() {
  return <svg className="sidebar-art" viewBox="0 0 244 142" aria-hidden="true" stroke="#8a81ff" strokeWidth=".85" fill="none">
    {Array.from({ length: 24 }, (_, i) => <path key={i} opacity={.36 + i * .018}
      d={`M-20 ${90 + i * 2} Q36 ${30 + i * 3.1} 107 ${73 + i * .95} T270 ${3 + i * 3.9}`} />)}
  </svg>
}
