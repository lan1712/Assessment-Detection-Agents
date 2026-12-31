import type { V2Client } from './workspace.ts'
import { LecturerOverview } from '../features/lecturer/overview/LecturerOverview.tsx'
import { StudentCatalog, type View } from '../features/student/assignments/StudentCatalog.tsx'
import type { UserRole } from './navigation.ts'

export function V2Overview({ api, role, view = 'overview' }: { api: V2Client; role: UserRole; view?: View }) {
  return role === 'student' ? <StudentCatalog api={api} view={view} /> : <LecturerOverview api={api} />
}
