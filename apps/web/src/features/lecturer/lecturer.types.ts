import type { AssignmentStatus } from './assignments/assignment.types.ts'

export type LecturerAssignment = { id: string; title: string; language: string; dueLabel: string; status: Capitalize<Lowercase<AssignmentStatus>> | AssignmentStatus; submissions: number }
export type GradebookRow = {
  id: string
  mockEvidence?: boolean
  blocked?: boolean
  assignmentTitle: string
  learner: string
  verdict: string
  tests: string
  risk: 'Low' | 'Medium' | 'High' | 'No result' | 'Scan failed' | 'Unknown'
  aiScore: string | null
  finalScore: string | null
  publication: 'Published' | 'Pending review' | 'Unpublished'
}
export type JobRow = { id: string; stage: 'JUDGE' | 'STATIC' | 'SIMILARITY' | 'ASSESS'; state: 'PENDING_DISPATCH' | 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'RETRY_WAIT' | 'FAILED'; updated: string }
