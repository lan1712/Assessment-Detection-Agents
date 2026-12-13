import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { SubmissionAdmissionError, uuid, type SubmissionRepository } from './submission.service.js';

const receiptFields = {
  id: true, assignment_id: true, student_id: true, upload_mode: true, original_filename: true, accepted_at: true
} as const;

export function submissionRepository(db: PrismaClient, options: { capacity: number; epoch: string }): SubmissionRepository {
  const { capacity, epoch } = options;
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 100 || !uuid.test(epoch)) {
    throw new RangeError('Invalid synthetic submission configuration');
  }

  return {
    async findMemberLanguage(assignment_id, student_id) {
      const row = await db.assignmentMembers.findUnique({
        where: { assignment_id_student_id: { assignment_id, student_id } },
        select: { rel_assignment_id: { select: { language: true, status: true } } }
      });
      const assignment = row?.rel_assignment_id;
      return assignment && assignment.status !== 'DRAFT' ? assignment.language : null;
    },

    async findSelf(assignment_id, student_id) {
      return db.submissions.findUnique({
        where: { assignment_id_student_id: { assignment_id, student_id } }, select: receiptFields
      });
    },

    async acceptSelf(input) {
      const { assignment_id, student_id, original_filename, language, source_code, source_sha256, byte_size } = input;
      const id = randomUUID();
      let readyToCommit = false;
      try {
        return await db.$transaction(async tx => {
          // Serialize intake with assignment closure and competing writers before any snapshot read.
          const [assignment] = await tx.$queryRaw<{ status: string; language: string }[]>`
            SELECT status, language FROM assignments WHERE id = ${assignment_id} FOR UPDATE`;
          if (!assignment || assignment.status === 'DRAFT') throw new SubmissionAdmissionError('ASSIGNMENT_NOT_FOUND');
          const members = await tx.$queryRaw<{ id: string }[]>`
            SELECT m.id FROM assignment_members m JOIN users u ON u.id = m.student_id
            WHERE m.assignment_id = ${assignment_id} AND m.student_id = ${student_id}
              AND u.is_active = 1 AND u.role = 'STUDENT' FOR UPDATE`;
          if (!members.length) throw new SubmissionAdmissionError('ASSIGNMENT_NOT_FOUND');
          if (assignment.status !== 'OPEN') throw new SubmissionAdmissionError('ASSIGNMENT_CLOSED');
          if (assignment.language !== language) throw new SubmissionAdmissionError('INVALID_REQUEST');
          const existing = await tx.submissions.findUnique({
            where: { assignment_id_student_id: { assignment_id, student_id } }, select: { id: true }
          });
          if (existing) throw new SubmissionAdmissionError('DUPLICATE_SUBMISSION');
          if (await tx.submissions.count({ where: { assignment_id } }) >= capacity) {
            throw new SubmissionAdmissionError('CAPACITY_REACHED');
          }

          // Same DB instant for cutoff and acceptance, including time spent waiting for locks.
          const inserted = await tx.$executeRaw`
            INSERT INTO submissions (id, assignment_id, student_id, uploaded_by, upload_mode,
              original_filename, language, source_code, source_sha256, byte_size, accepted_at)
            SELECT ${id}, a.id, ${student_id}, ${student_id}, 'SELF', ${original_filename},
              ${language}, ${source_code}, ${source_sha256}, ${byte_size}, UTC_TIMESTAMP(3)
            FROM assignments a WHERE a.id = ${assignment_id} AND a.deadline_at > UTC_TIMESTAMP(3)`;
          if (inserted !== 1) throw new SubmissionAdmissionError('DEADLINE_EXCEEDED');
          const row = await tx.submissions.findUniqueOrThrow({ where: { id }, select: receiptFields });
          const jobs = await tx.jobs.createMany({
            data: (['JUDGE', 'STATIC'] as const).map(stage => ({
              id: randomUUID(), job_key: stage + ':' + id + ':gen1', stage, submission_id: id,
              state: 'PENDING_DISPATCH' as const, generation: 1, attempts_used: 0, retry_budget: 3,
              fencing_token: 0n, execution_epoch: epoch, attempt_log: [], recovery_json: {},
              next_attempt_at: row.accepted_at, created_at: row.accepted_at, updated_at: row.accepted_at
            }))
          });
          if (jobs.count !== 2) throw new SubmissionAdmissionError('SERVICE_UNAVAILABLE');
          readyToCommit = true;
          return row;
        });
      } catch (error) {
        if (error instanceof SubmissionAdmissionError) throw error;
        if (!readyToCommit) throw new SubmissionAdmissionError('SERVICE_UNAVAILABLE');
        // A connection error after COMMIT may hide success. Only this attempt's ID proves it.
        const row = await db.submissions.findFirst({
          where: { id, assignment_id, student_id }, select: receiptFields
        }).catch(() => null);
        if (row) return row;
        throw new SubmissionAdmissionError('COMMIT_UNKNOWN');
      }
    }
  };
}
