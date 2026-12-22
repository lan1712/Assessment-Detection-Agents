import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { Jobs, PrismaClient } from '@prisma/client';
import { digest, sha256Hex } from '../integrations/shared/internal-http.js';
import { clock, intent, renew, type Save } from '../processing/jobs.js';
import { ensure } from '../processing/policy.js';

const profile = { source_mode: 'MOCK', profile_id: 'similarity-mock-v1' };
export async function freeze(db: PrismaClient, epoch: string, assignment: string) {
  await db.$transaction(async (tx) => {
    // Serialize the deadline cutoff with the Submission API intake lock.
    const rows = (await tx.$queryRaw`SELECT id FROM assignments WHERE id=${assignment}
      AND status='OPEN' AND deadline_at<=UTC_TIMESTAMP(3) FOR UPDATE`) as unknown[];
    if (!rows.length) return;
    const members = await tx.submissions.findMany({
      where: { assignment_id: assignment },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        source_sha256: true,
        back_jobs_submission_id: { select: { execution_epoch: true, stage: true } }
      }
    });
    if (!members.length) return;
    ensure(
      members.length <= 100 &&
        members.every(
          (m) =>
            m.back_jobs_submission_id.length === 2 &&
            m.back_jobs_submission_id.every((j) => j.execution_epoch === epoch) &&
            ['JUDGE', 'STATIC'].every((stage) => m.back_jobs_submission_id.some((j) => j.stage === stage))
        ),
      'EPOCH_MISMATCH'
    );
    const now = await clock(tx),
      id = randomUUID();
    const snapshot = members.map((m) => ({ submission_id: m.id, source_sha256: m.source_sha256 }));
    await tx.assignments.update({
      where: { id: assignment },
      data: { status: 'GRADING', closed_at: now, close_reason: 'DEADLINE', updated_at: now }
    });
    await tx.scanBatches.create({
      data: {
        id,
        assignment_id: assignment,
        snapshot_hash: digest(snapshot),
        member_count: members.length,
        created_at: now,
        provider_profile_json: profile,
        provider_profile_sha256: digest(profile)
      }
    });
    await tx.scanMembers.createMany({
      data: snapshot.map((m) => ({ ...m, id: randomUUID(), scan_batch_id: id }))
    });
    await tx.jobs.create({ data: intent('SIMILARITY', id, epoch, now) });
  });
}

export async function similarity(db: PrismaClient, url: string, job: Jobs): Promise<Save> {
  const contract = await import(pathToFileURL(resolve('mock-similarity/similarity-contract.mjs')).href);
  const batch = await db.scanBatches.findUniqueOrThrow({
    where: { id: job.scan_batch_id! },
    include: {
      rel_assignment_id: true,
      back_scan_members_scan_batch_id: {
        orderBy: { submission_id: 'asc' },
        include: { rel_submission_id: true }
      }
    }
  });
  const members = batch.back_scan_members_scan_batch_id;
  ensure(
    !batch.selected_attempt_id &&
      members.length === batch.member_count &&
      digest(profile) === batch.provider_profile_sha256 &&
      digest(members.map(({ submission_id, source_sha256 }) => ({ submission_id, source_sha256 }))) ===
        batch.snapshot_hash
  );
  const submissions = members.map((m) => {
    const { source_code, student_id, assignment_id } = m.rel_submission_id;
    ensure(assignment_id === batch.assignment_id && sha256Hex(source_code) === m.source_sha256);
    return { submission_id: m.submission_id, student_id, source_code };
  });
  const { language, template_code } = batch.rel_assignment_id;
  const body = { assignment_id: batch.assignment_id, language, template_code, submissions };
  ensure(!contract.validatePostPayload(body));
  const endpoint = url + contract.POST_PATH;
  const current = await db.scanAttempts.findFirst({ where: { scan_batch_id: batch.id } });
  if (!current) {
    const now = await clock(db),
      id = randomUUID();
    const deadline = new Date(now.getTime() + 900000);
    // Record uncertainty before the POST. No implicit second POST after connection loss.
    await db.$transaction(async (tx) => {
      await renew(tx, job);
      ensure(!(await tx.scanAttempts.count({ where: { scan_batch_id: batch.id } })), 'RECONCILE_SCAN');
      await tx.scanAttempts.create({
        data: {
          id,
          scan_batch_id: batch.id,
          attempt_no: 1,
          source_mode: 'MOCK',
          status: 'POST_UNKNOWN',
          requested_at: now,
          poll_deadline_at: deadline,
          provider_endpoint_id: profile.profile_id,
          recovery_json: {}
        }
      });
    });
    const post = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    ensure(post.status === 202, 'SCAN_POST_UNKNOWN');
    const scan = contract.validatePostResponse(await post.json()).scan_id;
    ensure(/^[\w-]{1,255}$/.test(scan));
    return async (tx) => {
      await tx.scanAttempts.update({ where: { id }, data: { remote_scan_id: scan, status: 'PROCESSING' } });
      return { pollMs: 5000 };
    };
  }
  const { remote_scan_id: scan, poll_deadline_at: deadline, id } = current;
  ensure(
    current.status === 'PROCESSING' &&
      current.source_mode === 'MOCK' &&
      scan &&
      /^[\w-]{1,255}$/.test(scan) &&
      deadline &&
      (await clock(db)) < deadline,
    'RECONCILE_SCAN'
  );
  const owners = Object.fromEntries(submissions.map((s) => [s.submission_id, s.student_id]));
  function poll(errors: number): Save {
    ensure(errors <= 3, 'SCAN_POLL_FAILED');
    return async (tx) => {
      await tx.scanAttempts.update({ where: { id }, data: { poll_error_count: errors } });
      return { pollMs: 5000 * 2 ** Math.max(0, errors - 1) };
    };
  }
  const r = await fetch(endpoint + '/' + scan, {
    redirect: 'error',
    signal: AbortSignal.timeout(10000)
  }).catch(() => null);
  if (!r || r.status === 429 || r.status === 503) {
    return poll(current.poll_error_count + 1);
  }
  ensure(r.status === 200, 'SCAN_REJECTED');

  const out = contract.validateScanResponse(await r.json(), scan, Object.keys(owners), owners);
  if (out.status === 'processing') return poll(0);
  ensure(out.status === 'done', 'SCAN_FAILED');
  const results = members.map((m) => {
    const row = out.results.find((v: { submission_id: string }) => v.submission_id === m.submission_id);
    const peer = row.matched_with_submission_id;
    ensure(peer === null || (peer !== m.submission_id && Object.hasOwn(owners, peer)));
    const lines = m.rel_submission_id.source_code.replace(/\n$/, '').split('\n').length;
    for (const span of row.matched_lines) ensure(span.to_line <= lines);
    return {
      id: randomUUID(),
      scan_attempt_id: id,
      scan_member_id: m.id,
      max_similarity: row.max_similarity.toFixed(2),
      risk_level: row.risk_level,
      matched_submission_id: peer,
      matched_lines: row.matched_lines,
      ai_explanation: row.ai_explanation,
      report_url: row.report_url,
      raw_result: row
    };
  });
  return async (tx) => {
    const received_at = await clock(tx);
    ensure(received_at < deadline, 'SCAN_TIMEOUT');
    await tx.similarityResults.createMany({ data: results.map((row) => ({ ...row, received_at })) });
    await tx.scanAttempts.update({ where: { id }, data: { status: 'DONE', completed_at: received_at } });
    await tx.scanBatches.update({
      where: { id: batch.id, selected_attempt_id: null },
      data: { selected_attempt_id: id }
    });
  };
}
