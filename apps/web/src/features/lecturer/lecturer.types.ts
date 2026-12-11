export type LecturerAssignment = { id: string; title: string; language: string; dueLabel: string; status: 'Open' | 'Grading' | 'Draft' | 'Completed'; submissions: number }
export type GradebookRow = { id: string; learner: string; verdict: 'Accepted' | 'Wrong answer' | 'Pending'; tests: string; risk: 'Low' | 'Medium' | 'High' | '—'; aiScore: string; finalScore: string; publication: 'Published' | 'Pending review' | 'Unpublished' }
export type JobRow = { id: string; stage: 'JUDGE' | 'STATIC' | 'SIMILARITY' | 'ASSESS'; state: 'SUCCEEDED' | 'QUEUED' | 'RETRY_WAIT' | 'FAILED'; updated: string }
