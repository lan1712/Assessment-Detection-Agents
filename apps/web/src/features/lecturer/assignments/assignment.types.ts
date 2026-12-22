export type AssignmentLanguage = 'cpp' | 'python'
export type AssignmentStatus = 'DRAFT' | 'OPEN' | 'CLOSED' | 'GRADING' | 'COMPLETED'

export type AssignmentDraftInput = {
  title: string
  statement: string
  language: AssignmentLanguage
  template_code: string
  deadline_at: string | null
}

export type AssignmentSummary = {
  id: string
  title: string
  language: AssignmentLanguage
  status: AssignmentStatus
  deadline_at: string | null
}

export type AssignmentTestCase = {
  input_text: string
  expected_output: string
  is_public: boolean
}

export type AssignmentRubricCriterion = {
  criterion_key: string
  label: string
  description: string
  max_score: string
}

export type LecturerAssignmentDetail = {
  assignment: AssignmentSummary
  statement: string
  template_code: string
  test_cases: AssignmentTestCase[]
  rubric: AssignmentRubricCriterion[]
}

export type OpenAssignmentResult = {
  assignment: AssignmentSummary
  join_code: string
}

export type AssignmentApiResponse<T> = {
  success: true
  data: T
}

export type AssignmentPagination = {
  page: number
  limit: number
  total: number
  total_pages: number
}
