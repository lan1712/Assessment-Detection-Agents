import type { Jobs, JobsStage } from '@prisma/client';
import { digest } from '../integrations/shared/internal-http.js';

export type WorkerMode = 'MOCK' | 'SANDBOX';

export const queueFor: Record<JobsStage, string> = {
  JUDGE: 'w23-q1-judge',
  STATIC: 'w23-q2-static',
  SIMILARITY: 'w23-q3-similarity-assess',
  ASSESS: 'w23-q3-similarity-assess'
};
export function delivery(job: Pick<Jobs, 'id' | 'generation' | 'fencing_token'>) {
  return { job_id: job.id, generation: job.generation, expected_fence: String(job.fencing_token) };
}
export type Delivery = ReturnType<typeof delivery>;
export const deliveryId = (msg: Delivery) => digest(msg);

export function ensure(ok: unknown, code = 'INVALID_EVIDENCE'): asserts ok {
  if (!ok) throw new Error(code);
}
export function cents(score: string) {
  ensure(typeof score === 'string' && /^(?:[0-9]\.\d{2}|10\.00)$/.test(score), 'INVALID_SCORE');
  return Number(score.replace('.', ''));
}
export function correctness(passed: number, total: number, maximum: string) {
  ensure(
    Number.isInteger(total) &&
      total >= 1 &&
      total <= 30 &&
      Number.isInteger(passed) &&
      passed >= 0 &&
      passed <= total &&
      cents(maximum) > 0
  );
  return (Math.round((cents(maximum) * passed) / total) / 100).toFixed(2);
}
export function mockOrigin(url: string) {
  const value = new URL(url);
  ensure(
    value.protocol === 'http:' && value.hostname === '127.0.0.1' && value.port && value.origin === url,
    'LOCAL_MOCK_REQUIRED'
  );
  return value.origin;
}
export function serviceOrigin(url: string, localOnly: boolean) {
  const value = new URL(url);
  ensure(
    (value.protocol === 'http:' || (!localOnly && value.protocol === 'https:')) &&
      value.origin === url &&
      (!localOnly || (value.protocol === 'http:' && value.hostname === '127.0.0.1' && Boolean(value.port))),
    localOnly ? 'LOCAL_MOCK_REQUIRED' : 'INVALID_SERVICE_URL'
  );
  return value.origin;
}