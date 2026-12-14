import { receipt, SubmissionAdmissionError, type AcceptedSubmission } from './submission.service.js';

export interface SubmissionState {
  submission: AcceptedSubmission;
  jobs: { stage: string; state: string; generation: number }[];
  evaluation: null | {
    publication_status: string; final_score: string | null; feedback_for_student: string;
    published_at: Date | null; adjusted: boolean;
    criterion_scores: { criterion_key: string; score: string }[];
  };
  sandbox: null | { verdict: string; passed_count: number; total_count: number; runtime_ms: number | null; memory_kib: number | null };
  code_metrics: null | { loc: number | null; function_count: number | null; max_loop_depth: number | null };
}

export function studentSubmissionView(record: SubmissionState) {
  const { evaluation } = record;
  let processing_status: 'ACCEPTED' | 'JUDGING' | 'WAITING_EVIDENCE' | 'ASSESSING' | 'PENDING_REVIEW' | 'PUBLISHED' | 'PROCESSING_ERROR';
  const latest = new Map<string, SubmissionState['jobs'][number]>();
  for (const job of record.jobs) if (!latest.has(job.stage) || latest.get(job.stage)!.generation < job.generation) latest.set(job.stage, job);
  const jobs = [...latest.values()];
  if (evaluation?.publication_status === 'PUBLISHED') processing_status = 'PUBLISHED';
  else if (evaluation?.publication_status === 'PENDING_REVIEW') processing_status = 'PENDING_REVIEW';
  else if (jobs.some(j => j.state === 'FAILED')) processing_status = 'PROCESSING_ERROR';
  else if (latest.has('ASSESS')) processing_status = 'ASSESSING';
  else if (jobs.some(j => j.stage === 'JUDGE' && ['QUEUED', 'RUNNING', 'RETRY_WAIT'].includes(j.state))) processing_status = 'JUDGING';
  else if (jobs.some(j => j.state !== 'PENDING_DISPATCH')) processing_status = 'WAITING_EVIDENCE';
  else processing_status = 'ACCEPTED';
  // Whitelist mỗi lớp; không serialize trực tiếp DB row hoặc diagnostic của Worker.
  const base = { submission: receipt(record.submission), processing_status, result: null, sandbox: null, code_metrics: null };
  if (processing_status !== 'PUBLISHED') return base;
  if (!evaluation?.published_at || !evaluation.final_score || !/^(?:[0-9]\.\d{2}|10\.00)$/.test(evaluation.final_score)) throw new SubmissionAdmissionError('SERVICE_UNAVAILABLE');
  return {
    ...base,
    result: {
      final_score: evaluation.final_score, feedback_for_student: evaluation.feedback_for_student, published_at: evaluation.published_at.toISOString(),
      criterion_scores: evaluation.adjusted ? null : evaluation.criterion_scores.map(c => ({ criterion_key: c.criterion_key, score: c.score }))
    },
    sandbox: record.sandbox ? { verdict: record.sandbox.verdict, passed_count: record.sandbox.passed_count, total_count: record.sandbox.total_count, runtime_ms: record.sandbox.runtime_ms, memory_kib: record.sandbox.memory_kib } : null,
    code_metrics: record.code_metrics ? { loc: record.code_metrics.loc, function_count: record.code_metrics.function_count, max_loop_depth: record.code_metrics.max_loop_depth } : null
  };
}
