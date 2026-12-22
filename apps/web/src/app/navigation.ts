export type UserRole = 'student' | 'lecturer'
export type NavigationItem = { label: string; to: string; icon: string; end?: boolean }
export type NavigationGroup = { label: string; items: NavigationItem[] }

export const studentNavigation: NavigationGroup[] = [
  { label: 'Workspace', items: [
    { label: 'Overview', to: '/student/dashboard', icon: '⌂' },
    { label: 'My assignments', to: '/student/assignments', icon: '▤', end: true },
    { label: 'Join assignment', to: '/student/join', icon: '+' },
  ] },
]

studentNavigation.push({ label: 'My assignment', items: [
  { label: 'Submit solution', to: '/student/submit', icon: '↑' },
  { label: 'My result', to: '/student/results', icon: '▥' },
] })

export const lecturerNavigation: NavigationGroup[] = [
  { label: 'Workspace', items: [
    { label: 'Overview', to: '/lecturer', icon: '⌂', end: true },
    { label: 'Assignments', to: '/lecturer/assignments', icon: '▤', end: true },
    { label: 'Create assignment', to: '/lecturer/assignments/new', icon: '+' },
  ] },
  { label: 'Assessment', items: [
    { label: 'Gradebook', to: '/lecturer/gradebook', icon: '▦' },
    { label: 'Similarity & Viva', to: '/lecturer/similarity-viva', icon: '◎' },
    { label: 'Batch upload', to: '/lecturer/batch-upload', icon: '↑' },
    { label: 'Job monitoring', to: '/lecturer/jobs', icon: '◷' },
  ] },
]

export function homeFor(role: UserRole, from?: unknown) {
  if (typeof from === 'string' && from.startsWith('/' + role + '/')) return from
  return role === 'student' ? '/student/dashboard' : '/lecturer'
}
