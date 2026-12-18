import { randomUUID } from 'node:crypto';
import type { Jobs, Prisma, PrismaClient } from '@prisma/client';
import { delivery, ensure, queueFor, type Delivery } from './policy.js';
import { AdapterError, ServiceError, TransportNotSent, TransportUnknown } from '../integrations/shared/internal-http.js';

export type Tx = Prisma.TransactionClient;
export type Save = (tx: Tx) => Promise<void | { pollMs: number }>;
export type Handler = (job: Jobs) => Promise<Save>;
export const owner = randomUUID();
export async function clock(tx: Tx) {
  const [row] = await tx.$queryRaw<{ now_db: Date }[]>`SELECT UTC_TIMESTAMP(3) AS now_db`;
  return row!.now_db;
}
export function intent(stage: 'SIMILARITY' | 'ASSESS', subject: string, epoch: string, now: Date) {
  return {
    id: randomUUID(),
    stage,
    job_key: stage + ':' + subject + ':gen1',
    submission_id: stage === 'ASSESS' ? subject : null,
    scan_batch_id: stage === 'SIMILARITY' ? subject : null,
    state: 'PENDING_DISPATCH' as const,
    generation: 1,
    attempts_used: 0,
    retry_budget: 2,
    fencing_token: 0n,
    execution_epoch: epoch,
    attempt_log: [],
    recovery_json: {},
    created_at: now,
    updated_at: now,
    next_attempt_at: now
  };
}

export async function claim(db: PrismaClient, epoch: string, queue: string, msg: Delivery) {
  return db.$transaction(async (tx) => {
    const row = await tx.jobs.findUnique({ where: { id: msg.job_id } });
    if (
      !row ||
      queueFor[row.stage] !== queue ||
      row.generation !== msg.generation ||
      delivery(row).expected_fence !== msg.expected_fence ||
      row.execution_epoch !== epoch
    )
      return null;
    const updated = await tx.$executeRaw`UPDATE jobs SET state='RUNNING', lease_owner=${owner},
      fencing_token=fencing_token+1, attempts_used=attempts_used+1,
      lease_until=UTC_TIMESTAMP(3)+INTERVAL 60 SECOND, updated_at=UTC_TIMESTAMP(3),
      attempt_log=JSON_ARRAY_APPEND(attempt_log,'$',JSON_OBJECT('token',CAST(fencing_token AS CHAR),
        'generation',generation,'started',UTC_TIMESTAMP(3)))
      WHERE id=${row.id} AND execution_epoch=${epoch} AND generation=${row.generation}
      AND fencing_token=${row.fencing_token} AND state IN ('PENDING_DISPATCH','QUEUED','RETRY_WAIT')
      AND attempts_used<=retry_budget AND next_attempt_at<=UTC_TIMESTAMP(3)`;
    return updated ? tx.jobs.findUniqueOrThrow({ where: { id: row.id } }) : null;
  });
}

export async function renew(tx: Tx, job: Jobs) {
  const count = await tx.$executeRaw`UPDATE jobs SET lease_until=UTC_TIMESTAMP(3)+INTERVAL 60 SECOND
    WHERE id=${job.id} AND execution_epoch=${job.execution_epoch} AND generation=${job.generation}
    AND fencing_token=${job.fencing_token} AND state='RUNNING' AND lease_owner=${owner}
    AND lease_until>UTC_TIMESTAMP(3)`;
  ensure(count === 1, 'LOST_LEASE');
}
export async function finish(
  db: PrismaClient,
  job: Jobs,
  save: Save,
  failure?: { code: string; retry: boolean }
) {
  return db.$transaction(async (tx) => {
    await renew(tx, job);
    const continuation = await save(tx);
    const now = await clock(tx);
    const retry = failure?.retry && job.attempts_used <= job.retry_budget;
    const state = continuation ? 'PENDING_DISPATCH' : retry ? 'RETRY_WAIT' : failure ? 'FAILED' : 'SUCCEEDED';
    const code = failure?.code ?? null;
    const changed = await tx.jobs.updateMany({
      where: {
        id: job.id,
        state: 'RUNNING',
        generation: job.generation,
        lease_owner: owner,
        lease_until: { gt: now },
        fencing_token: job.fencing_token,
        execution_epoch: job.execution_epoch
      },
      data: {
        state,
        lease_owner: null,
        lease_until: null,
        last_error_code: code,
        updated_at: now,
        attempts_used: continuation ? job.attempts_used - 1 : job.attempts_used,
        next_attempt_at: continuation
          ? new Date(now.getTime() + continuation.pollMs)
          : retry
            ? new Date(now.getTime() + 5000 * 2 ** (job.attempts_used - 1))
            : null,
        attempt_log: [
          ...(Array.isArray(job.attempt_log) ? job.attempt_log.slice(-30) : []),
          { state, code, token: String(job.fencing_token), ended: now.toISOString() }
        ]
      }
    });
    ensure(changed.count === 1, 'LOST_LEASE');
    if (state === 'FAILED' && job.scan_batch_id) {
      await tx.scanAttempts.updateMany({
        where: { scan_batch_id: job.scan_batch_id, status: 'PROCESSING' },
        data: { status: 'TECHNICAL_FAILED', completed_at: now, error_code: code }
      });
      await tx.submissions.updateMany({
        where: { back_scan_members_submission_id: { is: { scan_batch_id: job.scan_batch_id } } },
        data: { assessment_blocker_json: { stage: job.stage, code } }
      });
    }
    if (state === 'FAILED' && job.submission_id)
      await tx.submissions.update({
        where: { id: job.submission_id },
        data: { assessment_blocker_json: { stage: job.stage, code } }
      });
    return state;
  });
}
export async function processDelivery(
  db: PrismaClient,
  epoch: string,
  queue: string,
  msg: Delivery,
  handle: Handler
) {
  const job = await claim(db, epoch, queue, msg);
  if (!job) return;
  const timer = setInterval(() => {
    void renew(db, job).catch(() => clearInterval(timer));
  }, 15000);
  try {
    let save: Save;
    try {
      save = await handle(job);
    } catch (err) {
      const isIdempotentStage = job.stage === 'STATIC' || job.stage === 'JUDGE';
      const retry =
        err instanceof TransportNotSent ||
        (err instanceof TransportUnknown && isIdempotentStage) ||
        (err instanceof ServiceError && err.retryable && isIdempotentStage);
      const reason = err instanceof AdapterError ? err.code : err instanceof Error ? err.message : '';
      const code =
        err instanceof Error && err.constructor.name === 'MalformedResponse'
          ? 'INVALID_SCAN'
          : /^[A-Z][A-Z_0-9]{1,79}$/.test(reason)
            ? reason
            : 'WORKER_ERROR';
      await finish(db, job, async () => {}, { retry, code });
      console.error(job.id, job.stage, code);
      return;
    }
    const state = await finish(db, job, save);
    console.log(job.id, job.stage, state);
  } finally {
    clearInterval(timer);
  }
}

export async function recover(db: PrismaClient, epoch: string) {
  // Replay only pure mock jobs or GET for a scan whose remote ID is already durable.
  await db.$executeRaw`UPDATE jobs SET
    state=IF((stage IN ('JUDGE','STATIC') OR (stage='SIMILARITY' AND EXISTS (
        SELECT 1 FROM scan_attempts s WHERE s.scan_batch_id=jobs.scan_batch_id AND s.status='PROCESSING'
        AND s.remote_scan_id IS NOT NULL AND s.poll_deadline_at>UTC_TIMESTAMP(3)))) AND attempts_used<=retry_budget,'RETRY_WAIT','FAILED'),
    fencing_token=fencing_token+1, next_attempt_at=UTC_TIMESTAMP(3)+INTERVAL 5 SECOND,
    lease_until=NULL,lease_owner=NULL,last_error_code='LEASE_EXPIRED',updated_at=UTC_TIMESTAMP(3)
    WHERE execution_epoch=${epoch} AND state='RUNNING' AND lease_until<=UTC_TIMESTAMP(3)`;
}