import { randomUUID } from 'node:crypto';
import type { Jobs, PrismaClient, SandboxTestResultsStatus, SandboxResultsVerdict } from '@prisma/client';
import { JudgeAdapter } from '../integrations/judge/judge-adapter.js';
import { digest, isObj, ServiceError, sha256Hex } from '../integrations/shared/internal-http.js';
import { clock, type Save, type Tx } from '../processing/jobs.js';
import { correctness, ensure, type WorkerMode } from '../processing/policy.js';

export async function cases(tx: Tx, assignment_id: string) {
  const rows = await tx.testCases.findMany({ where: { assignment_id }, orderBy: { ordinal: 'asc' } });
  ensure(rows.length && rows.length <= 30 && rows.every((r, i) => r.ordinal === i + 1), 'INVALID_TESTS');
  return rows.map((r) => ({
    test_case_id: r.id,
    input: r.input_text,
    expected_output: r.expected_output,
    weight: '1.00'
  }));
}
function metric(value: unknown): number | null {
  if (value === null) return null;
  ensure(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
  return value;
}
export async function judge(
  db: PrismaClient,
  api: JudgeAdapter,
  job: Jobs,
  mode: WorkerMode = 'MOCK'
): Promise<Save> {
  const sub = await db.submissions.findUniqueOrThrow({ where: { id: job.submission_id! } });
  const { language, source_code, source_sha256, assignment_id } = sub;
  ensure(sha256Hex(source_code) === source_sha256);
  const ready = await api.ready();
  const notReady = mode === 'MOCK' ? 'MOCK_NOT_READY' : 'JUDGE_NOT_READY';
  // Only the readiness GET has run. Retry temporary unavailability within the job budget.
  if (ready.status === 503) throw new ServiceError(503, notReady, true, null);
  if (ready.status === 401 || ready.status === 403)
    throw new ServiceError(ready.status, 'JUDGE_AUTH_FAILED', false, null);
  ensure(ready.status === 200 && isObj(ready.body) && ready.body.status === 'ready', notReady);
  const common = { language, source_code, source_sha256 };
  if (job.stage === 'STATIC') {
    const { data: d } = await api.static(job, common);
    const {
      metrics,
      analysis_version,
      grammar_version,
      parse_status,
      style_issues,
      diagnostics,
      style_issues_truncated,
      diagnostics_truncated
    } = d;
    ensure(
      isObj(metrics) &&
        typeof analysis_version === 'string' &&
        typeof grammar_version === 'string' &&
        (parse_status === 'OK' || parse_status === 'PARTIAL') &&
        Array.isArray(style_issues) &&
        Array.isArray(diagnostics) &&
        typeof style_issues_truncated === 'boolean' &&
        typeof diagnostics_truncated === 'boolean'
    );
    const loc = metric(metrics.loc),
      function_count = metric(metrics.function_count),
      max_loop_depth = metric(metrics.max_loop_depth);
    return async (tx) => {
      await tx.codeMetrics.create({
        data: {
          id: randomUUID(),
          submission_id: sub.id,
          source_sha256,
          analysis_version,
          parse_status,
          loc,
          function_count,
          max_loop_depth,
          style_issues,
          diagnostics,
          style_issues_truncated,
          diagnostics_truncated,
          analysis_metadata: { grammar_version },
          completed_at: await clock(tx)
        }
      });
    };
  }
  const test_cases = await cases(db, assignment_id);
  const test_set_hash = digest(test_cases);
  const rubric = await db.rubrics.findUniqueOrThrow({
    where: { assignment_id },
    include: { back_rubric_criteria_rubric_id: true }
  });
  const maximum = rubric.back_rubric_criteria_rubric_id
    .find((row) => row.criterion_key === 'correctness')
    ?.max_score.toFixed(2);
  ensure(maximum, 'CORRECTNESS_REQUIRED');
  const { data: d } = await api.judge(job, {
    ...common,
    test_cases,
    test_set_hash,
    resource_profile: language + '-v1'
  });
  const { test_results, judge_version, overall_verdict, limits_json } = d;
  const validVersion =
    typeof judge_version === 'string' &&
    judge_version.trim().length > 0 &&
    (mode === 'MOCK' ? judge_version.startsWith('mock-') : !judge_version.startsWith('mock-'));
  ensure(
    Array.isArray(test_results) &&
      validVersion &&
      isObj(limits_json) &&
      typeof overall_verdict === 'string'
  );
  const ce = overall_verdict === 'CE';
  ensure(d.compilation_status === (ce ? 'CE' : 'SUCCESS'));
  const id = randomUUID();
  const results = test_results.map((row, i) => {
    ensure(isObj(row) && typeof row.verdict === 'string' && typeof row.output_truncated === 'boolean');
    ensure(
      ce
        ? row.verdict === 'NOT_RUN' && row.runtime_ms === null && row.memory_kib === null
        : ['AC', 'WA', 'TLE', 'MLE', 'RE', 'OLE'].includes(row.verdict)
    );
    return {
      id: randomUUID(),
      sandbox_result_id: id,
      test_case_id: test_cases[i]!.test_case_id,
      status: row.verdict as SandboxTestResultsStatus,
      runtime_ms: metric(row.runtime_ms),
      memory_kib: metric(row.memory_kib),
      output_truncated: row.output_truncated
    };
  });
  const passed_count = results.filter((r) => r.status === 'AC').length,
    total_count = results.length;
  ensure(ce || overall_verdict === (results.find((r) => r.status !== 'AC')?.status ?? 'AC'));
  ensure(
    d.passed_tests === passed_count &&
      d.passed_weight === passed_count.toFixed(2) &&
      d.total_weight === total_count.toFixed(2)
  );
  const correctness_score = correctness(passed_count, total_count, maximum);
  const values = (key: 'runtime_ms' | 'memory_kib') =>
    results.flatMap((r) => (r[key] === null ? [] : [r[key]]));
  const times = values('runtime_ms'),
    memory = values('memory_kib');
  return async (tx) => {
    await tx.sandboxResults.create({
      data: {
        id,
        submission_id: sub.id,
        source_sha256,
        judge_version,
        test_set_hash,
        verdict: overall_verdict as SandboxResultsVerdict,
        passed_count,
        total_count,
        correctness_score,
        passed_weight: passed_count,
        total_weight: total_count,
        runtime_ms: times.length ? Math.max(...times) : null,
        memory_kib: memory.length ? Math.max(...memory) : null,
        limits_json: JSON.parse(JSON.stringify(limits_json)),
        completed_at: await clock(tx)
      }
    });
    await tx.sandboxTestResults.createMany({ data: results });
  };
}