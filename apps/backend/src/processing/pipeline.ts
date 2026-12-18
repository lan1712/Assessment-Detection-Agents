import { Queue, Worker } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { AiHarnessAdapter } from '../integrations/ai-harness/ai-harness-adapter.js';
import { JudgeAdapter } from '../integrations/judge/judge-adapter.js';
import { UUID_RE, sha256Hex } from '../integrations/shared/internal-http.js';
import { assessmentConfig } from '../workers/assessment-config.js';
import { assess, prepare } from '../workers/assessment.js';
import { judge } from '../workers/judge.js';
import { freeze, similarity } from '../workers/similarity.js';
import { clock, processDelivery, recover, type Handler } from './jobs.js';
import {
  delivery,
  deliveryId,
  ensure,
  mockOrigin,
  queueFor,
  serviceOrigin,
  type Delivery,
  type WorkerMode
} from './policy.js';

type FailureSource = 'QUEUE' | 'BULLMQ' | 'JOB' | 'POLL';

// Only expose stable labels. Driver messages may include connection details or payloads.
export function workerDiagnostic(source: FailureSource, error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  if (typeof code === 'string') {
    if (['P1001', 'P1002', 'P1017', 'P2024'].includes(code)) return 'WORKER_DATABASE_UNAVAILABLE';
    if (/^P[0-9]{4}$/.test(code)) return 'WORKER_DATABASE_ERROR';
    if (
      (source === 'QUEUE' || source === 'BULLMQ') &&
      ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE'].includes(code)
    )
      return 'WORKER_REDIS_UNAVAILABLE';
  }
  return source === 'JOB' ? 'WORKER_JOB_FAILED' : `WORKER_${source}_ERROR`;
}

function required(name: string) {
  const value = process.env[name];
  ensure(value, 'CONFIG_REQUIRED');
  return value;
}
export async function startPipeline() {
  const rawMode = required('WORKER_MODE');
  ensure(rawMode === 'MOCK' || rawMode === 'SANDBOX', 'INVALID_WORKER_MODE');
  const mode: WorkerMode = rawMode;
  if (mode === 'MOCK') {
    ensure(required('APP_PROFILE') === 'synthetic', 'MOCK_ONLY');
  }
  const epoch = required('DEPLOYMENT_EPOCH');
  ensure(UUID_RE.test(epoch));
  const mysql = new URL(required('DATABASE_URL')),
    redis = new URL(required('WORKER_REDIS_URL'));
  ensure(
    mysql.protocol === 'mysql:' &&
      mysql.hostname === '127.0.0.1' &&
      mysql.pathname.length > 1 &&
      redis.protocol === 'redis:' &&
      redis.hostname === '127.0.0.1' &&
      redis.port !== '6380' &&
      !redis.search &&
      ['', '/', '/0'].includes(redis.pathname) &&
      !mysql.searchParams.has('socket')
  );
  const judgeUrl =
    mode === 'MOCK'
      ? mockOrigin(required('JUDGE_MOCK_URL'))
      : serviceOrigin(process.env.JUDGE_URL ?? required('JUDGE_MOCK_URL'), false);
  const judgeKey =
      mode === 'MOCK'
        ? required('JUDGE_MOCK_KEY')
        : (process.env.JUDGE_API_KEY ?? required('JUDGE_MOCK_KEY')),
    aiKey = required('AI_HARNESS_LOCAL_KEY');
  ensure(judgeKey !== aiKey);
  const judgeClient = new JudgeAdapter({
    baseUrl: judgeUrl,
    apiKey: judgeKey,
    timeoutMs: 120000,
    allowNonLocal: mode === 'SANDBOX'
  });
  const staticClient = new JudgeAdapter({
    baseUrl: judgeUrl,
    apiKey: judgeKey,
    timeoutMs: 30000,
    allowNonLocal: mode === 'SANDBOX'
  });
  const aiConfig = assessmentConfig(process.env);
  const ai = new AiHarnessAdapter({
    baseUrl: aiConfig.url,
    apiKey: aiKey,
    timeoutMs: 180000
  });
  const simUrl = mockOrigin(required('SIMILARITY_MOCK_URL'));
  const content = readFileSync(required('WORKER_PROMPT_V3'), 'utf8');
  const hash = sha256Hex(content);
  const db = new PrismaClient({ datasources: { db: { url: mysql.href } } });
  const connection = {
    host: redis.hostname,
    port: Number(redis.port || 6379),
    username: decodeURIComponent(redis.username) || undefined,
    password: decodeURIComponent(redis.password) || undefined,
    maxRetriesPerRequest: null
  };
  const prefix = 'mvp51-' + epoch;
  await db.promptVersions.upsert({
    where: { version_label_content_hash: { version_label: 'v3', content_hash: hash } },
    update: {},
    create: {
      id: randomUUID(),
      version_label: 'v3',
      content_hash: hash,
      git_ref: 'synthetic-local',
      prompt_content: content,
      created_at: await clock(db)
    }
  });
  const handle: Handler = (job) => {
    switch (job.stage) {
      case 'SIMILARITY':
        return similarity(db, simUrl, job);
      case 'ASSESS':
        return assess(db, ai, job, hash, aiConfig);
      case 'JUDGE':
        return judge(db, judgeClient, job, mode);
      case 'STATIC':
        return judge(db, staticClient, job, mode);
    }
  };
  const names = [...new Set(Object.values(queueFor))];
  const report = (source: FailureSource, queue?: string) => (error: unknown) =>
    console.error(workerDiagnostic(source, error), source, queue ?? 'pipeline');
  const queues = new Map(
    names.map((name) => [
      name,
      new Queue(name, {
        prefix,
        connection: { ...connection, maxRetriesPerRequest: 1, enableOfflineQueue: false }
      }).on('error', report('QUEUE', name))
    ])
  );
  // Single lane for Judge and Static. Don't claim a lease while waiting in this process.
  let lane = Promise.resolve();
  const workers = names.map((name) =>
    new Worker<Delivery>(
      name,
      async (item) => {
        const run = () => processDelivery(db, epoch, name, item.data, handle);
        if (name === queueFor.ASSESS) return run();
        const result = lane.then(run);
        lane = result.catch(() => {});
        return result;
      },
      { connection, prefix, concurrency: 1 }
    )
      .on('error', report('BULLMQ', name))
      .on('failed', (_job, error) => report('JOB', name)(error))
  );

  async function tick() {
    await recover(db, epoch);
    const now = await clock(db);
    const due = await db.assignments.findMany({
      where: {
        status: 'OPEN',
        deadline_at: { lte: now },
        back_submissions_assignment_id: {
          some: { back_jobs_submission_id: { some: { execution_epoch: epoch } } }
        }
      },
      select: { id: true },
      take: 50
    });
    for (const row of due)
      await freeze(db, epoch, row.id).catch(() => console.error(row.id, 'FREEZE_BLOCKED'));
    const ready = await db.submissions.findMany({
      where: {
        back_jobs_submission_id: {
          some: { execution_epoch: epoch, stage: 'JUDGE', state: 'SUCCEEDED' },
          none: { stage: 'ASSESS' }
        },
        AND: {
          back_jobs_submission_id: { some: { execution_epoch: epoch, stage: 'STATIC', state: 'SUCCEEDED' } }
        },
        back_scan_members_submission_id: {
          is: { rel_scan_batch_id: { selected_attempt_id: { not: null } } }
        },
        back_evaluations_official_submission_id: null
      },
      select: { id: true },
      take: 100
    });
    for (const row of ready)
      await prepare(db, row.id, epoch, hash, aiConfig).catch(() => console.error(row.id, 'ASSESS_BLOCKED'));
    const pending = await db.jobs.findMany({
      where: {
        execution_epoch: epoch,
        next_attempt_at: { lte: now },
        state: { in: ['PENDING_DISPATCH', 'RETRY_WAIT', 'QUEUED'] }
      },
      select: { id: true, stage: true, generation: true, fencing_token: true, state: true },
      orderBy: { updated_at: 'asc' },
      take: 50
    });
    for (const job of pending) {
      const msg = delivery(job);
      try {
        await queues.get(queueFor[job.stage])!.add(job.stage, msg, {
          jobId: deliveryId(msg),
          attempts: 1,
          removeOnComplete: true,
          removeOnFail: true
        });
      } catch (error) {
        report('QUEUE', queueFor[job.stage])(error);
        // Leave the database intent pending for the next poll.
        return;
      }
      await db.jobs.updateMany({
        where: {
          id: job.id,
          generation: job.generation,
          fencing_token: job.fencing_token,
          execution_epoch: epoch,
          state: job.state
        },
        data: { state: 'QUEUED', updated_at: now }
      });
    }
  }
  let active: Promise<void> | undefined;
  function poll() {
    if (!active)
      active = tick()
        .catch(report('POLL'))
        .finally(() => {
          active = undefined;
        });
  }
  const timer = setInterval(poll, 2000);
  return async () => {
    clearInterval(timer);
    await active;
    await Promise.all(workers.map((w) => w.close()));
    await Promise.all([...queues.values()].map((q) => q.close()));
    await db.$disconnect();
  };
}
