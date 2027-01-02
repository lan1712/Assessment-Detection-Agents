// Frontend-only model of 1.4.0-review.5. Not a replacement for the v1 client.
export const languages = ['cpp', 'python'] as const
export type Language = typeof languages[number]
export type Format = 'TEXT' | 'HTML'
export type LineRange = { from_line: number; to_line: number }
export type LanguageConfig = { language: Language; template: string; editable_lines: LineRange[] }
export type Problem = { title: string; statement: string; format: Format; languages: LanguageConfig[] }
export type Criterion = { key: string; description: string; max_score: number }
export type CreateRevision = Problem & { assessment_id?: string; rubric: Criterion[] }
export type RevisionIdentity = { assessment_id: string; revision_id: string }
export type RevisionSummary = RevisionIdentity & { title: string; version: number; approved: boolean }
export type RevisionDetail = RevisionSummary & Problem & { rubric: Criterion[] }
export type PublicTest = { input: string; expected_output: string }
export type StudentAssignment = Problem & { public_tests: PublicTest[]; ide_queue?: true }
export type ManualCase = PublicTest & { visibility: 'PUBLIC' | 'HIDDEN' }
export type TestDraft = ManualCase & {
  id: string; verified: boolean; origin?: 'MANUAL' | 'MOCK' | 'GEMINI'
  version?: number; verified_by?: string | null; verified_at?: string | null
  verification_method?: 'MANUAL' | 'MOCK' | null
}
export type EditTestRequest = ManualCase & { version: number }
export type VerifyTestRequest = { version: number }
export type TestWriteResponse = { test: TestDraft }
export type TestList = { state: 'PROCESSING' | 'DONE' | 'FAILED'; tests: TestDraft[] }

export type Classroom = { id: string; name: string }
export type Member = { student_id: string; student_code: string; display_name: string }
export type Schedule = { deadline_at: string; mode: 'AUTO' | 'MANUAL' }
export type CreateDelivery = Schedule & { opens_at: string; revision_id: string; class_id: string; student_codes?: string[] }
export type Delivery = Omit<CreateDelivery, 'student_codes'> & {
  id: string; revision: number; status: 'SCHEDULED' | 'OPEN' | 'CLOSED' | 'GRADING' | 'COMPLETED'
}
export type GradePreview = { delivery_id: string; class_name: string; title: string; revision: number; received: number; eligible: number; will_close: boolean }
export type Batch = { delivery_id: string; batch_id: string; accepted_count: number; closed_at: string }
export type BatchProgress = { batch: Batch; status: 'GRADING' | 'BLOCKED' | 'AWAITING_REVIEW' | 'COMPLETED'; published: number; blocked: number }
export type Submission = { language: Language; file: File }
export type Receipt = { submission_id: string; accepted_at: string; language: Language }
export type Source = { language: Language; source_code: string }
export type RunInput = Source & ({ mode: 'RUN_CODE'; input: string } | { mode: 'RUN_TEST'; input?: never })
export type RunResult =
  | { status: 'QUEUED' | 'PROCESSING' | 'FAILED'; error_code?: string; output?: never; passed?: never; total?: never }
  | { status: 'DONE'; output: string; passed?: never; total?: never }
  | { status: 'DONE'; passed: number; total: number; output?: never }

export type Pair = { left_id: string; right_id: string; percent: number; left_lines: LineRange[]; right_lines: LineRange[] }
export type UnavailableReason = 'NO_PEER' | 'PROVIDER_ERROR'
export type Similarity =
  | { availability: 'UNAVAILABLE'; reason: UnavailableReason; pairs: [] }
  | { availability: 'AVAILABLE' | 'PARTIAL' | 'WAITING'; pairs: Pair[]; reason?: never; provider?: 'GROUP11' }
export type VivaQuestion = { question: string; expected_answer: string; evidence_lines: LineRange[] }

export type Published = { status: 'PUBLISHED'; final_score: number; ai_feedback: string; teacher_feedback?: string }
export const unpublishedStatuses = [
  'SUBMITTED', 'PROCESSING', 'WAITING_SIMILARITY', 'GRADING', 'WAITING_DEADLINE',
  'PENDING_REVIEW', 'HELD', 'MEET_LECTURER', 'FAILED',
] as const
type UnpublishedStatus = typeof unpublishedStatuses[number]
export type StudentResult = Published | {
  status: UnpublishedStatus
  final_score?: never; ai_feedback?: never; teacher_feedback?: never
}
type Confirmation = { viva_confirmed: boolean; teacher_feedback?: string }
export type Review = { revision: number } & (
  | (Confirmation & { decision: 'KEEP'; final_score?: never; private_reason?: never })
  | (Confirmation & { decision: 'ADJUST'; final_score: number; private_reason: string })
  | { decision: 'REVOKE'; private_reason: string; final_score?: never; teacher_feedback?: never; viva_confirmed?: never }
)
export type ReviewResult = Published | { status: 'REVOKED' }
export type GradebookRow = {
  can_regrade?: boolean
  gemini_qa_viva?: boolean
  viva_source_excerpt?: LineRange
  submission_id: string; language: Language; revision: number
  student_id: string; student_code: string; held: boolean
  proposed_score?: number; risk?: 'low' | 'medium' | 'high' | null
  blocker_code?: JobBlocker; max_similarity?: number; reason?: UnavailableReason
  publication_method?: 'AUTO' | Review['decision']
} & (
  | { status: 'WAITING_DEADLINE'; held: false; risk: 'low'; final_score?: never; blocker_code?: never; reason?: never }
  | { status: Exclude<UnpublishedStatus, 'WAITING_DEADLINE'>; final_score?: never }
  | { status: 'PUBLISHED'; final_score?: number }
)

export type RetryReason = 'JUDGE_UNAVAILABLE' | 'STATIC_UNAVAILABLE' | 'SIMILARITY_UNAVAILABLE'
  | 'AI_LIMIT_REACHED' | 'PROCESSING_INTERRUPTED' | 'STORAGE_UNAVAILABLE'
export type JobBlocker = RetryReason | 'AI_ACCESS_UNVERIFIED' | 'AI_RESULT_UNCONFIRMED'
  | 'INPUT_REVIEW_REQUIRED' | 'EVIDENCE_INVALID' | 'PROCESSING_ERROR'
type Target =
  | { stage: 'SIMILARITY'; submission_id?: never }
  | { stage: 'JUDGE' | 'STATIC' | 'ASSESS' | 'VIVA'; submission_id: string }
type Recovery =
  | { state: 'QUEUED' | 'RUNNING' | 'SUCCEEDED'; recovery_action: 'NONE'; reason_code?: never; next_retry_at?: never; blocker_code?: never }
  | { state: 'QUEUED'; recovery_action: 'AUTO_RETRY'; reason_code: RetryReason; next_retry_at: string; blocker_code?: never }
  | { state: 'FAILED' | 'BLOCKED'; recovery_action: 'CONTACT_SUPPORT'; blocker_code: JobBlocker; reason_code?: never; next_retry_at?: never }
export type DeliveryJob = Target & Recovery & {
  job_id: string; language: Language; generation: number; attempts: number; max_attempts: number
}
export type JobQuery = { stage?: Target['stage']; state?: Recovery['state']; language?: Language; cursor?: string; limit?: number }
export type JobPage = { items: DeliveryJob[]; next_cursor?: string }
export type ApiFailure = { code: string; request_id: string; batch_id?: string }
