import { prepareSubmissionSource, type SubmissionLanguage, type SubmissionPart } from './submission.validation.js';
import type { SubmissionState } from './submission.status.js';

export type AdmissionErrorCode = 'ACCESS_DENIED' | 'INVALID_REQUEST' | 'ASSIGNMENT_NOT_FOUND' | 'ASSIGNMENT_CLOSED' | 'DEADLINE_EXCEEDED' | 'DUPLICATE_SUBMISSION' | 'CAPACITY_REACHED' | 'SERVICE_UNAVAILABLE' | 'COMMIT_UNKNOWN';
export class SubmissionAdmissionError extends Error {
  readonly code: AdmissionErrorCode;
  constructor(code: AdmissionErrorCode) { super(code); this.name = 'SubmissionAdmissionError'; this.code = code; }
}

type PreparedSource = ReturnType<typeof prepareSubmissionSource>;
export type AcceptedSubmission = {
  id: string; assignment_id: string; student_id: string; upload_mode: 'SELF' | 'LECTURER'; original_filename: string; accepted_at: Date;
};

export interface SubmissionAdmissionRepository {
  /** Student membership-scoped lookup. No assignment metadata if not accessible. */
  findMemberLanguage(assignmentId: string, studentId: string): Promise<SubmissionLanguage | null>;
  /** T2: lock assignment; recheck membership, OPEN, DB deadline, capacity and language;
   * atomically persist submission AND JUDGE/STATIC durable job intents, with DB uniqueness.
   * Resolve uncertain commits according to the shared policy; never blindly replay.
   * Return only after the transaction commits; no Redis/HTTP call inside transaction. */
  acceptSelf(input: PreparedSource & { assignment_id: string; student_id: string }): Promise<AcceptedSubmission>;
}

export interface SubmissionRepository extends SubmissionAdmissionRepository {
  findSelf(assignmentId: string, studentId: string): Promise<AcceptedSubmission | null>;
  findSelfState(assignmentId: string, studentId: string): Promise<SubmissionState | null>;
}

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function receipt(row: AcceptedSubmission) {
  return { id: row.id, assignment_id: row.assignment_id, student_id: row.student_id, upload_mode: row.upload_mode,
    original_filename: row.original_filename, accepted_at: row.accepted_at.toISOString() };
}

export function createSubmissionService(repository: SubmissionAdmissionRepository, limits: { maxFileBytes: number }) {
  return {
    async submit(assignmentId: string, actor: { id: string; role: string }, parts: readonly SubmissionPart[]) {
      if (actor.role !== 'STUDENT') throw new SubmissionAdmissionError('ACCESS_DENIED');
      if (!uuid.test(assignmentId) || !uuid.test(actor.id)) throw new SubmissionAdmissionError('INVALID_REQUEST');
      const id = assignmentId.toLowerCase();
      const language = await repository.findMemberLanguage(id, actor.id);
      if (!language) throw new SubmissionAdmissionError('ASSIGNMENT_NOT_FOUND');
      if (language !== 'cpp' && language !== 'python') throw new SubmissionAdmissionError('SERVICE_UNAVAILABLE');
      const source = prepareSubmissionSource(parts, language, limits);
      const row = await repository.acceptSelf({ ...source, assignment_id: id, student_id: actor.id });
      // Explicit projection; no raw source, hidden tests, hashes or queue metadata in the public response.
      return receipt(row);
    }
  };
}
