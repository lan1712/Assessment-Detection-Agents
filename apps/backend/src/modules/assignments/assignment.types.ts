import type { Role } from '../auth/auth.js';

export type AssignmentStatus = 'DRAFT' | 'OPEN' | 'CLOSED' | 'GRADING' | 'COMPLETED';
export interface AssignmentActor { id: string; role: Role }
export interface AssignmentInput {
  title: string;
  statement: string;
  language: 'cpp' | 'python';
  template_code: string;
  deadline_at: Date | null;
}
export interface AssignmentSummary {
  id: string;
  title: string;
  language: 'cpp' | 'python';
  status: AssignmentStatus;
  deadline_at: Date | null;
}
export interface AssignmentRow extends AssignmentSummary, AssignmentInput {
  lecturer_id: string;
  creation_key: string | null;
  creation_payload_sha256: string | null;
}
export interface NewDraft extends AssignmentInput {
  id: string;
  lecturer_id: string;
  creation_key: string;
  creation_payload_sha256: string;
}
export interface AssignmentDetailRecord {
  assignment: AssignmentSummary;
  statement: string;
  template_code: string;
  test_cases: { input_text: string; expected_output: string; is_public: boolean }[];
  rubric: { criterion_key: string; label: string; description: string; max_score: string }[];
}
export interface AssignmentRepository {
  createDraft(data: NewDraft): Promise<{ assignment: AssignmentRow; created: boolean }>;
  listVisible(actor: AssignmentActor, page: number, limit: number): Promise<{ rows: AssignmentSummary[]; total: number }>;
  findVisibleById(id: string, actor: AssignmentActor): Promise<AssignmentDetailRecord | null>;
}
