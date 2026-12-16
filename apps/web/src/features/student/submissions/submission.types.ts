export type SubmissionProcessingStatus =
  | 'ACCEPTED'
  | 'JUDGING'
  | 'WAITING_EVIDENCE'
  | 'ASSESSING'
  | 'PENDING_REVIEW'
  | 'PUBLISHED'
  | 'PROCESSING_ERROR'

export type SubmissionReceipt = {
  id: string
  assignment_id: string
  student_id: string
  upload_mode: 'SELF' | 'LECTURER'
  original_filename: string
  accepted_at: string
}

export type StudentSubmissionView = {
  submission: SubmissionReceipt
  processing_status: SubmissionProcessingStatus
  result: null | {
    final_score: string
    feedback_for_student: string
    published_at: string
    criterion_scores: null | { criterion_key: string; score: string }[]
  }
  sandbox: null | {
    verdict: string
    passed_count: number
    total_count: number
    runtime_ms: number | null
    memory_kib: number | null
  }
  code_metrics: null | {
    loc: number | null
    function_count: number | null
    max_loop_depth: number | null
  }
}
