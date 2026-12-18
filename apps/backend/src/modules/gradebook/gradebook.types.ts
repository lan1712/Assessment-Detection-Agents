import type { Role } from '../auth/auth.js';
export interface ResultActor { id: string; role: Role }
export interface SubmissionReceipt { id: string; assignment_id: string; student_id: string; upload_mode: string; original_filename: string; accepted_at: string }
export interface SandboxSummary { verdict: string; passed_count: number; total_count: number; runtime_ms: number | null; memory_kib: number | null }
export interface Provenance { source_mode: string; selected_attempt_id: string; provider_profile_sha256: string }
export interface AssessmentBlocker { code: string; can_recheck: false }
export interface GradebookRow {
  submission: SubmissionReceipt; sandbox: SandboxSummary | null; risk_level: string | null;
  ai_score: string | null; final_score: string | null; publication_status: string;
  student_code: string; display_name: string; provenance: Provenance | null; assessment_blocker: AssessmentBlocker | null;
}
export interface JobSummary { id: string; stage: string; state: string; last_error_code: string | null; generation: number; can_retry: false; retry_block_reason: string }
export interface LineRange { from_line: number; to_line: number }
export interface EvidenceRef { kind: string; reference: string }
export interface ReviewEventView { reviewer_id: string; reviewed_at: string; decision: string; ai_score: string; final_score: string; reason: string | null }
export interface LecturerEvaluation {
  evaluation_id: string; ai_score: string; final_score: string | null; publication_status: string;
  criterion_scores: { criterion_key: string; score: string; reasoning: string; max_score: string; scoring_source: string; evidence_refs: EvidenceRef[] }[];
  feedback_for_student: string;
  viva_questions: { question: string; expected_answer: string; evidence_lines: LineRange[]; question_type: string }[];
  review_event: ReviewEventView | null;
}
export interface LecturerSubmissionView {
  submission: SubmissionReceipt; jobs: JobSummary[]; sandbox: SandboxSummary | null;
  similarity: { risk_level: string; max_similarity: string; report_url: string; matched_lines: LineRange[]; ai_explanation: string | null } | null;
  evaluation: LecturerEvaluation | null; student_code: string; display_name: string;
  provenance: Provenance | null; assessment_blocker: AssessmentBlocker | null;
  code_metrics: { parse_status: string; loc: number | null; function_count: number | null; max_loop_depth: number | null } | null;
}
export interface SourceView { submission_id: string; source_code: string; original_filename: string; language: string }
export interface GradebookRepository {
  list(assignmentId: string, actor: ResultActor, page: number, limit: number): Promise<{ rows: GradebookRow[]; total: number } | null>;
  detail(assignmentId: string, submissionId: string, actor: ResultActor): Promise<LecturerSubmissionView | null>;
  source(assignmentId: string, submissionId: string, actor: ResultActor): Promise<SourceView | null>;
}
