export type LecturerAssignment = { id: string; title: string; language: string; dueLabel: string; status: 'Open' | 'Grading' | 'Draft' | 'Completed'; submissions: number }
export type GradebookRow = {
  id: string
  mockEvidence?: boolean
  assignmentTitle: string
  learner: string
  verdict: string
  tests: string
  risk: 'Low' | 'Medium' | 'High' | 'None'
  aiScore: string | null
  finalScore: string | null
  publication: 'Published' | 'Pending review' | 'Unpublished'
}
export type JobRow = { id: string; stage: 'JUDGE' | 'STATIC' | 'SIMILARITY' | 'ASSESS'; state: 'SUCCEEDED' | 'QUEUED' | 'RETRY_WAIT' | 'FAILED'; updated: string }
