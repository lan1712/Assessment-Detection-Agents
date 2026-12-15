import { randomUUID } from 'node:crypto';
import { Prisma, type Jobs, type PrismaClient } from '@prisma/client';
import { AiHarnessAdapter } from '../integrations/ai-harness/ai-harness-adapter.js';
import { digest, isObj, sha256Hex } from '../integrations/shared/internal-http.js';
import { clock, intent, renew, type Save, type Tx } from '../processing/jobs.js';
import { cents, correctness, ensure } from '../processing/policy.js';
import { cases } from './judge.js';

const profile = {
  provider: 'MOCK',
  model_id: 'synthetic-only',
  sdk_version: 'mock-v1',
  renderer_version: 'v3',
  tool_version: 'v1',
  validator_version: 'v1',
  price_schedule_sha256: null,
  policy_sha256: digest('synthetic-only'),
  parameters: { temperature: null, top_p: null, seed: null, max_output_tokens: 4000 }
};
const grant = {
  llm_calls: 10,
  input_tokens: 20000,
  output_tokens: 10000,
  repair_rounds: 2,
  cost_micro_usd: null
};
const json = (v: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(v));

async function evidence(tx: Tx, submission_id: string, epoch: string, promptHash: string) {
  const sub = await tx.submissions.findUniqueOrThrow({
    where: { id: submission_id },
    include: { rel_assignment_id: true }
  });
  const { assignment_id, source_code, language, source_sha256 } = sub;
  ensure(sha256Hex(source_code) === source_sha256);
  const batch = await tx.scanBatches.findUniqueOrThrow({ where: { assignment_id } });
  ensure(batch.selected_attempt_id && batch.provider_profile_sha256 === digest(batch.provider_profile_json));
  const attempt = await tx.scanAttempts.findUniqueOrThrow({ where: { id: batch.selected_attempt_id } });
  ensure(attempt.scan_batch_id === batch.id && attempt.status === 'DONE' && attempt.source_mode === 'MOCK');
  const member = await tx.scanMembers.findUniqueOrThrow({ where: { submission_id } });
  ensure(member.scan_batch_id === batch.id && member.source_sha256 === source_sha256);
  const jobs = await tx.jobs.findMany({
    where: {
      execution_epoch: epoch,
      state: 'SUCCEEDED',
      OR: [
        { submission_id, stage: { in: ['JUDGE', 'STATIC'] } },
        { stage: 'SIMILARITY', scan_batch_id: batch.id }
      ]
    }
  });
  ensure(jobs.length === 3 && new Set(jobs.map((j) => j.stage)).size === 3);
  const sim = await tx.similarityResults.findUniqueOrThrow({
    where: {
      scan_attempt_id_scan_member_id: { scan_attempt_id: attempt.id, scan_member_id: member.id }
    }
  });
  const rubric = await tx.rubrics.findUniqueOrThrow({
    where: { assignment_id },
    include: { back_rubric_criteria_rubric_id: { orderBy: { ordinal: 'asc' } } }
  });
  const criteria = rubric.back_rubric_criteria_rubric_id;
  const maximum = criteria.find((r) => r.criterion_key === 'correctness')?.max_score.toFixed(2);
  ensure(maximum && criteria.reduce((total, c) => total + cents(c.max_score.toFixed(2)), 0) === 1000);
  const sandbox = await tx.sandboxResults.findUniqueOrThrow({
    where: { submission_id },
    include: { back_sandbox_test_results_sandbox_result_id: true }
  });
  const tests = await cases(tx, assignment_id);
  const rows = sandbox.back_sandbox_test_results_sandbox_result_id;
  const score = correctness(sandbox.passed_count, sandbox.total_count, maximum);
  ensure(
    sandbox.source_sha256 === source_sha256 &&
      sandbox.test_set_hash === digest(tests) &&
      sandbox.total_count === tests.length &&
      rows.length === tests.length &&
      sandbox.correctness_score.toFixed(2) === score &&
      rows.filter((r) => r.status === 'AC').length === sandbox.passed_count
  );
  const metrics = await tx.codeMetrics.findUniqueOrThrow({ where: { submission_id } });
  ensure(metrics.source_sha256 === source_sha256 && isObj(metrics.analysis_metadata));
  const prompt = await tx.promptVersions.findUniqueOrThrow({
    where: {
      version_label_content_hash: {
        version_label: 'v3',
        content_hash: promptHash
      }
    }
  });
  ensure(sha256Hex(prompt.prompt_content) === promptHash, 'PROMPT_MISMATCH');
  const snapshot = {
    schema_version: '1.1',
    mode: 'OFFICIAL',
    experiment_method: null,
    assignment_id,
    submission_id,
    sample_id: null,
    dataset_sha256: null,
    replicate_no: null,
    language,
    source_code,
    source_sha256,
    problem_statement: sub.rel_assignment_id.statement,
    rubric: {
      rubric_id: rubric.id,
      version: rubric.version,
      criteria: criteria.map((c) => ({
        criterion_key: c.criterion_key,
        label: c.label,
        description: c.description,
        max_score: c.max_score.toFixed(2),
        ordinal: c.ordinal
      }))
    },
    sandbox_evidence: {
      sandbox_result_id: sandbox.id,
      source_sha256,
      test_set_hash: sandbox.test_set_hash,
      judge_version: sandbox.judge_version,
      resource_profile: language + '-v1',
      verdict: sandbox.verdict,
      passed_count: sandbox.passed_count,
      total_count: sandbox.total_count,
      correctness_score: score,
      test_results: tests.map(({ test_case_id }, i) => {
        const r = rows.find((t) => t.test_case_id === test_case_id);
        ensure(r);
        return {
          test_case_id,
          ordinal: i + 1,
          verdict: r.status,
          weight: 1,
          runtime_ms: r.runtime_ms === null ? null : Number(r.runtime_ms),
          memory_kib: r.memory_kib === null ? null : Number(r.memory_kib)
        };
      })
    },
    static_evidence: {
      code_metrics_id: metrics.id,
      source_sha256,
      analysis_version: metrics.analysis_version,
      grammar_version: metrics.analysis_metadata.grammar_version,
      parse_status: metrics.parse_status,
      metrics: {
        loc: metrics.loc,
        function_count: metrics.function_count,
        max_loop_depth: metrics.max_loop_depth
      },
      style_issues: metrics.style_issues,
      diagnostics: metrics.diagnostics,
      style_issues_truncated: metrics.style_issues_truncated,
      diagnostics_truncated: metrics.diagnostics_truncated
    },
    similarity_evidence: {
      similarity_result_id: sim.id,
      selected_attempt_id: attempt.id,
      scan_batch_id: batch.id,
      provider_profile_sha256: batch.provider_profile_sha256,
      max_similarity: sim.max_similarity.toFixed(2),
      risk_level: sim.risk_level,
      matched_lines: sim.matched_lines,
      ai_explanation: sim.ai_explanation
    },
    prompt_version: 'v3',
    prompt_sha256: promptHash,
    model_profile: profile,
    profile_sha256: digest(profile)
  };
  return { snapshot, criteria, promptId: prompt.id };
}

export async function prepare(db: PrismaClient, submission_id: string, epoch: string, hash: string) {
  await db.$transaction(async (tx) => {
    const sub = await tx.$queryRaw`SELECT id FROM submissions WHERE id=${submission_id} FOR UPDATE`;
    ensure(Array.isArray(sub) && sub.length);
    if (await tx.jobs.count({ where: { submission_id, stage: 'ASSESS' } })) return;
    const { snapshot } = await evidence(tx, submission_id, epoch, hash);
    await tx.jobs.create({
      data: {
        ...intent('ASSESS', submission_id, epoch, await clock(tx)),
        input_snapshot_json: json(snapshot),
        input_snapshot_sha256: digest(snapshot),
        budget_limit_json: grant,
        budget_usage_json: {},
        budget_reserved_json: {},
        repair_rounds_used: 0
      }
    });
  });
}

export async function assess(
  db: PrismaClient,
  api: AiHarnessAdapter,
  job: Jobs,
  promptHash: string
): Promise<Save> {
  const submission_id = job.submission_id!;
  const { snapshot, criteria, promptId } = await evidence(
    db,
    submission_id,
    job.execution_epoch!,
    promptHash
  );
  ensure(
    digest(snapshot) === job.input_snapshot_sha256 &&
      digest(job.input_snapshot_json) === job.input_snapshot_sha256 &&
      digest(job.budget_limit_json) === digest(grant),
    'SNAPSHOT_MISMATCH'
  );
  const ready = await api.ready();
  ensure(ready.status === 'ready' && ready.deployment_epoch === job.execution_epoch, 'AI_NOT_READY');
  const run_key = job.id;
  const binding = {
    job_id: job.id,
    run_key,
    generation: job.generation,
    fencing_token: String(job.fencing_token),
    deployment_epoch: job.execution_epoch,
    service_instance_id: ready.service_instance_id,
    profile_sha256: snapshot.profile_sha256,
    snapshot_sha256: job.input_snapshot_sha256
  };
  const now = await clock(db),
    deadline = new Date(now.getTime() + 170000);
  const budget_reservation = {
    reservation_id: randomUUID(),
    created_at: now.toISOString(),
    deadline_at: deadline.toISOString(),
    binding,
    granted: grant
  };
  await db.$transaction(async (tx) => {
    await renew(tx, job);
    await tx.jobs.update({
      where: { id: job.id },
      data: { budget_reserved_json: budget_reservation, run_deadline_at: deadline }
    });
  });
  const { data } = await api.assess({
    schema_version: '1.1',
    mode: 'OFFICIAL',
    experiment_method: null,
    snapshot,
    binding,
    budget_reservation
  });
  const { validation, assessment: a } = data;
  ensure(
    data.mode === 'OFFICIAL' &&
      data.schema_version === '1.1' &&
      data.experiment_method === null &&
      isObj(validation) &&
      validation.tool_coverage === 3 &&
      Array.isArray(validation.tool_trace) &&
      validation.tool_trace.length === 3
  );
  for (const field of ['sandbox_evidence', 'static_evidence', 'similarity_evidence'] as const) {
    ensure(
      validation.tool_trace.some(
        (t) =>
          t.tool_name === 'get_' + field &&
          t.status === 'SUCCESS' &&
          t.result_sha256 === digest(snapshot[field])
      ),
      'TOOL_HASH_MISMATCH'
    );
  }
  const high = snapshot.similarity_evidence.risk_level === 'high';
  ensure(
    isObj(a) &&
      a.plagiarism_flag === high &&
      typeof a.feedback_for_student === 'string' &&
      a.feedback_for_student.trim()
  );
  const { criterion_scores, viva_questions, total_score, feedback_for_student } = a;
  ensure(
    Array.isArray(criterion_scores) &&
      criterion_scores.length === criteria.length &&
      typeof total_score === 'string'
  );
  const id = randomUUID();
  const scores = criteria.map((c) => {
    const row = criterion_scores.find((r) => r.criterion_key === c.criterion_key);
    const fixed = c.criterion_key === 'correctness';
    ensure(
      row &&
        row.max_score === c.max_score.toFixed(2) &&
        cents(row.score) <= cents(row.max_score) &&
        row.scoring_source === (fixed ? 'DETERMINISTIC' : 'AI') &&
        (!fixed || row.score === snapshot.sandbox_evidence.correctness_score) &&
        typeof row.reasoning === 'string' &&
        Array.isArray(row.evidence_refs) &&
        row.evidence_refs.length > 0,
      'INVALID_SCORE'
    );
    return {
      id: randomUUID(),
      evaluation_id: id,
      rubric_criterion_id: c.id,
      criterion_key: c.criterion_key,
      score: row.score,
      reasoning: row.reasoning,
      scoring_source: row.scoring_source,
      evidence_refs: row.evidence_refs
    };
  });
  ensure(scores.reduce((n, r) => n + cents(r.score), 0) === cents(total_score), 'TOTAL_MISMATCH');
  ensure(
    Array.isArray(viva_questions) && (high ? [2, 3].includes(viva_questions.length) : !viva_questions.length)
  );
  const matched = snapshot.similarity_evidence.matched_lines;
  const viva = viva_questions.map((q, i) => {
    ensure(
      typeof q.question === 'string' &&
        q.question.trim() &&
        typeof q.expected_answer === 'string' &&
        q.expected_answer.trim() &&
        Array.isArray(matched) &&
        Array.isArray(q.evidence_lines) &&
        q.evidence_lines.length
    );
    for (const line of q.evidence_lines)
      ensure(
        Number.isInteger(line.from_line) &&
          Number.isInteger(line.to_line) &&
          line.from_line <= line.to_line &&
          matched.some((span: any) => span.from_line <= line.from_line && span.to_line >= line.to_line)
      );
    return {
      id: randomUUID(),
      evaluation_id: id,
      ordinal: i + 1,
      question: q.question,
      expected_answer: q.expected_answer,
      question_type: q.question_type,
      evidence_lines: q.evidence_lines
    };
  });
  return async (tx) => {
    const validated_at = await clock(tx);
    ensure(
      validated_at < deadline &&
        digest((await evidence(tx, submission_id, job.execution_epoch!, promptHash)).snapshot) ===
          job.input_snapshot_sha256
    );
    await tx.evaluations.create({
      data: {
        id,
        run_key,
        evaluation_type: 'OFFICIAL',
        submission_id,
        official_submission_id: submission_id,
        sandbox_result_id: snapshot.sandbox_evidence.sandbox_result_id,
        code_metrics_id: snapshot.static_evidence.code_metrics_id,
        similarity_result_id: snapshot.similarity_evidence.similarity_result_id,
        rubric_id: snapshot.rubric.rubric_id,
        prompt_version_id: promptId,
        evidence_hash: job.input_snapshot_sha256!,
        assessment_job_id: job.id,
        provider: profile.provider,
        model_id: profile.model_id,
        model_config: profile,
        ai_score: total_score,
        feedback_for_student,
        plagiarism_flag: high,
        validation_meta: json(validation),
        publication_status: 'PENDING_REVIEW',
        validated_at
      }
    });
    await tx.criterionScores.createMany({ data: scores });
    if (viva.length) await tx.vivaQuestions.createMany({ data: viva });
    await tx.jobs.update({
      where: { id: job.id },
      data: {
        budget_usage_json: json(data.usage),
        budget_reserved_json: {},
        repair_rounds_used: Number(validation.repair_rounds_used)
      }
    });
    await tx.submissions.update({
      where: { id: submission_id },
      data: { assessment_blocker_json: Prisma.DbNull }
    });
  };
}
