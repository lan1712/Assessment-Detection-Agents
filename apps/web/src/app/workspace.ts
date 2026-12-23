import type { AuthMode } from '../features/auth/auth.types.ts'
import type { createV2Client } from '../shared/api/v2/client.ts'
import type { UserRole } from './navigation.ts'

export function workspaceMode(mode: AuthMode, env: ImportMetaEnv) {
  if (mode === 'mock') return 'mock'
  if (env.VITE_STAGE_AUTH === '1') return 'stage'
  return env.VITE_TV5_V2 === '1' ? 'v2' : 'legacy'
}

export type V2Client = ReturnType<typeof createV2Client>

export async function loadOverview(api: V2Client, role: UserRole, signal: AbortSignal) {
  if (role === 'lecturer') return { role, rows: await api.listClasses(signal) }
  return { role, rows: await api.myDeliveries(signal) }
}
