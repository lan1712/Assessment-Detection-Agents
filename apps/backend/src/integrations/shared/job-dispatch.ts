// Ánh xạ Job DTO (bảng `jobs` của TV2) -> identity gửi sang service (contract RC1/RC2). Fail-closed: không đủ điều kiện thì KHÔNG gọi mạng.
import { DispatchRejected, UUID_RE } from './internal-http.js';

export type JobStage = 'JUDGE' | 'STATIC' | 'SIMILARITY' | 'ASSESS';
export type JobState = 'PENDING_DISPATCH' | 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'RETRY_WAIT' | 'FAILED';

/** Phần của hàng `jobs` mà adapter cần (khớp tên cột schema.prisma). fencing_token là BigInt trong DB, chuỗi trong DTO JSON. */
export interface JobRow {
  id: string;
  job_key: string;
  stage: JobStage;
  submission_id: string | null;
  scan_batch_id: string | null;
  state: JobState;
  generation: number;
  fencing_token: bigint | string;
  execution_epoch: string | null;
}

export const MAX_GENERATION = 2; // ck_jobs_2: generation 1..2
const INT64_MAX = (1n << 63n) - 1n; // BigInt của Prisma/MySQL là signed 64-bit

export interface DispatchIdentity {
  job_id: string;
  generation: number;
  fencing_token: string; // contract: ^[0-9]+$
  submission_id: string;
  deployment_epoch: string; // = jobs.execution_epoch (quy ước TV6, TV2 xác nhận: Judge/Static thiếu epoch thì reject dispatch)
}

function fencingString(v: bigint | string): string {
  let n: bigint;
  try {
    if (typeof v === 'string' && !/^[0-9]+$/.test(v)) throw new Error('format');
    n = BigInt(v);
  } catch {
    throw new DispatchRejected('fencing_token phải là số nguyên không âm', 'FENCING_TOKEN_INVALID');
  }
  if (n < 0n || n > INT64_MAX) throw new DispatchRejected('fencing_token ngoài miền signed BigInt không âm', 'FENCING_TOKEN_INVALID');
  return n.toString();
}

/** Identity cho stage JUDGE/STATIC. */
export function dispatchIdentity(job: JobRow, expectedStage: 'JUDGE' | 'STATIC'): DispatchIdentity {
  if (job.stage !== expectedStage) throw new DispatchRejected(`Job stage ${job.stage} không phải ${expectedStage}`, 'STAGE_MISMATCH');
  if (!UUID_RE.test(job.id)) throw new DispatchRejected('jobs.id không phải UUID', 'JOB_ID_INVALID');
  if (job.submission_id === null || !UUID_RE.test(job.submission_id) || job.scan_batch_id !== null) {
    throw new DispatchRejected('JUDGE/STATIC cần submission_id (UUID) và không có scan_batch_id (ck_jobs_1)', 'SUBJECT_INVALID');
  }
  if (!Number.isInteger(job.generation) || job.generation < 1 || job.generation > MAX_GENERATION) {
    throw new DispatchRejected(`generation phải trong 1..${MAX_GENERATION} (ck_jobs_2)`, 'GENERATION_INVALID');
  }
  if (job.execution_epoch === null || !UUID_RE.test(job.execution_epoch)) {
    throw new DispatchRejected('execution_epoch thiếu hoặc không phải UUID: reject dispatch', 'EXECUTION_EPOCH_MISSING');
  }
  return {
    job_id: job.id, generation: job.generation, fencing_token: fencingString(job.fencing_token),
    submission_id: job.submission_id, deployment_epoch: job.execution_epoch,
  };
}

/**
 * Dispatch identity của Worker (vd. jobId của BullMQ): đổi theo generation.
 * KHÁC với `jobs.job_key` trong DB: job_key là khóa logic CỐ ĐỊNH của một job (LLD-01: retry giữ cùng logical job/job_key).
 */
export const dispatchKey = (job: Pick<JobRow, 'id' | 'generation'>): string => `${job.id}:g${job.generation}`;
