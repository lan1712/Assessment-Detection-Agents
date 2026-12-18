import assert from 'node:assert/strict';
import test from 'node:test';
import type { Jobs, PrismaClient } from '@prisma/client';
import { processDelivery } from '../../src/processing/jobs.js';
import { queueFor, delivery } from '../../src/processing/policy.js';
import {
  TransportNotSent,
  TransportUnknown,
  ServiceError,
  ContractViolation
} from '../../src/integrations/shared/internal-http.js';
import { workerDiagnostic } from '../../src/processing/pipeline.js';

async function fail(stage: Jobs['stage'], error: Error, attempts = 1) {
  const job = {
    id: 'synthetic',
    generation: 1,
    fencing_token: 1n,
    stage,
    execution_epoch: 'demo',
    submission_id: 'sample',
    attempts_used: attempts,
    retry_budget: 3
  };
  type JobWrite = { state: string; last_error_code: string; attempt_log: { code: string }[] };
  type BlockerWrite = { assessment_blocker_json: { stage: string; code: string } };
  let saved: JobWrite | undefined;
  let blocker: BlockerWrite | undefined;
  const db = {
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(db),
    $executeRaw: async () => 1,
    $queryRaw: async () => [{ now_db: new Date(0) }],
    jobs: {
      findUnique: async () => job,
      findUniqueOrThrow: async () => job,
      updateMany: async ({ data }: { data: JobWrite }) => {
        saved = data;
        return { count: 1 };
      }
    },
    submissions: {
      update: async ({ data }: { data: BlockerWrite }) => {
        blocker = data;
      }
    }
  };
  await processDelivery(db as unknown as PrismaClient, 'demo', queueFor[stage], delivery(job), async () => {
    throw error;
  });
  assert.ok(saved);
  assert.ok(!JSON.stringify([saved, blocker]).includes('private detail'));
  return [saved, blocker] as const;
}

for (const stage of ['JUDGE', 'STATIC'] as const) {
  test(stage + ' preserves transport codes across retry and final blocker', async () => {
    for (const error of [
      new TransportNotSent('private detail', 'NOT_SENT'),
      new TransportUnknown('private detail', 'RESPONSE_UNKNOWN')
    ]) {
      const [retry] = await fail(stage, error);
      assert.equal(retry.state, 'RETRY_WAIT');
      assert.equal(retry.last_error_code, error.code);
      assert.equal(retry.attempt_log[0]?.code, error.code);
      const [last, sub] = await fail(stage, error, 4);
      assert.equal(last.state, 'FAILED');
      assert.deepEqual(sub?.assessment_blocker_json, { stage, code: error.code });
    }
  });
}
test('ASSESS never retries uncertain delivery or quota errors', async () => {
  for (const error of [
    new TransportUnknown('private detail', 'RESPONSE_UNKNOWN'),
    new ServiceError(429, 'QUOTA_EXCEEDED', true, null)
  ]) {
    const [last] = await fail('ASSESS', error);
    assert.equal(last.state, 'FAILED');
    assert.equal(last.last_error_code, error.code);
  }
});
test('invalid evidence and unsafe messages are terminal and sanitized', async () => {
  for (const [err, code] of [
    [new ContractViolation('private detail', 'RESPONSE_NOT_JSON'), 'RESPONSE_NOT_JSON'],
    [new Error('private detail'), 'WORKER_ERROR']
  ] as const) {
    const [last] = await fail('JUDGE', err);
    assert.equal(last.state, 'FAILED');
    assert.equal(last.last_error_code, code);
  }
});
test('distinguishes queue, redis, database, job and poll failures without logging raw errors', () => {
  const privateError = new Error('private detail');
  assert.equal(workerDiagnostic('QUEUE', privateError), 'WORKER_QUEUE_ERROR');
  assert.equal(workerDiagnostic('BULLMQ', privateError), 'WORKER_BULLMQ_ERROR');
  assert.equal(workerDiagnostic('JOB', privateError), 'WORKER_JOB_FAILED');
  assert.equal(workerDiagnostic('POLL', privateError), 'WORKER_POLL_ERROR');
  assert.equal(
    workerDiagnostic('QUEUE', Object.assign(privateError, { code: 'ECONNREFUSED' })),
    'WORKER_REDIS_UNAVAILABLE'
  );
  assert.equal(workerDiagnostic('POLL', { code: 'P1001' }), 'WORKER_DATABASE_UNAVAILABLE');
  assert.equal(workerDiagnostic('JOB', { code: 'P2002' }), 'WORKER_DATABASE_ERROR');
});

test('readiness 503 retries within budget, authentication errors stop immediately', async () => {
  const { judge } = await import('../../src/workers/judge.js');
  const { sha256Hex } = await import('../../src/integrations/shared/internal-http.js');
  const db = {
    submissions: {
      findUniqueOrThrow: async () => ({ source_code: 'demo', source_sha256: sha256Hex('demo') })
    }
  };
  for (const status of [503, 401, 403]) {
    const api = { ready: async () => ({ status, body: { status: 'not_ready' } }) };
    const error = await judge(
      db as unknown as PrismaClient,
      api as unknown as Parameters<typeof judge>[1],
      { stage: 'JUDGE', submission_id: 'sample' } as Jobs,
      'SANDBOX'
    ).catch((e) => e);
    assert.ok(error instanceof Error);
    const [first] = await fail('JUDGE', error);
    assert.equal(first.state, status === 503 ? 'RETRY_WAIT' : 'FAILED');
    assert.equal(first.last_error_code, status === 503 ? 'JUDGE_NOT_READY' : 'JUDGE_AUTH_FAILED');
    assert.equal((await fail('JUDGE', error, 4))[0].state, 'FAILED');
  }
});
