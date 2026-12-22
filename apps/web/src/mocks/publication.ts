import type { StudentResult } from '../shared/api/v2/types.ts'

export const scenarios = ['low', 'medium', 'high', 'NO_PEER'] as const
type Scenario = typeof scenarios[number]
export type Assessment = {
  revision: number; scenario: Scenario; proposed: number; held: boolean
  method?: 'KEEP' | 'ADJUST' | 'AUTO' | 'REVOKE'
  score?: number; feedback?: string
}
export type Action =
  | { type: 'ASSESS'; scenario: Scenario; score: number }
  | { type: 'HOLD' | 'RELEASE' }
  | { type: 'REVOKE'; reason: string }
  | { type: 'KEEP'; feedback?: string; viva?: boolean }
  | { type: 'ADJUST'; score: number; reason: string; feedback?: string; viva?: boolean }

function validScore(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10 && Number(value.toFixed(2)) === value
}

function score(value: number) {
  if (!validScore(value))
    throw new Error('Enter a score from 0 to 10 with up to two decimal places.')
  return value
}

export function change(previous: Assessment | undefined, action: Action): Assessment {
  if (action.type === 'ASSESS' && !previous && scenarios.includes(action.scenario))
    return { revision: 1, scenario: action.scenario, proposed: score(action.score), held: false }
  if (!previous) throw new Error('Choose a mock assessment first.')
  const next = { ...previous, revision: previous.revision + 1 }
  const published = previous.method && previous.method !== 'REVOKE'
  if ((action.type === 'REVOKE' || action.type === 'ADJUST') && !action.reason?.trim())
    throw new Error('Enter a private reason.')
  // This local demo validates the private reason without storing it in shared browser storage.
  if (action.type === 'REVOKE' && published)
    return { revision: next.revision, scenario: next.scenario, proposed: next.proposed, held: false, method: 'REVOKE' }
  if (!previous.method && (action.type === 'HOLD' || action.type === 'RELEASE') && previous.held === (action.type === 'RELEASE'))
    return { ...next, held: !previous.held }
  if (!previous.held && (action.type === 'ADJUST' || (action.type === 'KEEP' && !published))) {
    if (previous.scenario === 'high' && action.viva !== true) throw new Error('Confirm the in-person Viva first.')
    return { ...next, method: action.type, score: score(action.type === 'KEEP' ? previous.proposed : action.score),
      feedback: action.feedback?.trim() || undefined }
  }
  throw new Error('This action is not available for the current result.')
}

export function worker(a: Assessment, deadline: string | undefined, simulatedTime: number): Assessment {
  if (a.scenario !== 'low' || a.held || a.method || !deadline || !(simulatedTime >= Date.parse(deadline))) return a
  return { ...a, revision: a.revision + 1, method: 'AUTO', score: score(a.proposed) }
}

export function resultFor(a?: Assessment, deadline?: string, now = Date.now()): StudentResult {
  if (!a) return { status: 'SUBMITTED' }
  if (!scenarios.includes(a.scenario) || !validScore(a.proposed) || typeof a.held !== 'boolean' ||
      !Number.isSafeInteger(a.revision) || a.revision < 1 ||
      (a.feedback !== undefined && typeof a.feedback !== 'string') ||
      (a.method === 'AUTO' && (a.scenario !== 'low' || !deadline)) ||
      (a.method && !['KEEP', 'ADJUST', 'AUTO', 'REVOKE'].includes(a.method))) return { status: 'FAILED' }
  if (a.held) return { status: 'HELD' }
  if (a.method === 'REVOKE') return { status: 'PENDING_REVIEW' }
  if (a.method === 'KEEP' || a.method === 'ADJUST' || a.method === 'AUTO') {
    if (!validScore(a.score) || (a.method !== 'ADJUST' && a.score !== a.proposed)) return { status: 'FAILED' }
    return { status: 'PUBLISHED', final_score: a.score, ai_feedback: 'Synthetic assessment. No code was executed.',
      ...(a.feedback && { teacher_feedback: a.feedback }) }
  }
  if (a.scenario === 'high') return { status: 'MEET_LECTURER' }
  if (a.scenario === 'low' && deadline) return { status: now < Date.parse(deadline) ? 'WAITING_DEADLINE' : 'GRADING' }
  return { status: 'PENDING_REVIEW' }
}
