export type StudentAssignment = {
  id: string
  title: string
  course: string
  language: string
  dueLabel: string
  status: 'Open' | 'In progress' | 'Submitted'
}

export type AssignmentStatus = 'DRAFT' | 'OPEN' | 'CLOSED' | 'GRADING' | 'COMPLETED'

export type StudentAssignmentSummary = {
  id: string
  title: string
  language: 'cpp' | 'python'
  status: AssignmentStatus
  deadline_at: string | null
}

export type StudentAssignmentTestCase = {
  input_text: string
  expected_output: string
  is_public: boolean
}

export type StudentAssignmentRubricCriterion = {
  criterion_key: string
  label: string
  description: string
  max_score: string
}

export type StudentAssignmentDetail = {
  assignment: StudentAssignmentSummary
  statement: string
  template_code: string
  test_cases: StudentAssignmentTestCase[]
  rubric: StudentAssignmentRubricCriterion[]
}

export type StudentAssignmentPagination = {
  page: number
  limit: number
  total: number
  total_pages: number
}

export type StudentJoinResult = {
  assignment: StudentAssignmentSummary
  membership_created: boolean
}
