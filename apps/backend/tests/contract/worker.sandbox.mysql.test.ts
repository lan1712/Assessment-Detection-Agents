import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app.js';
import { submissionRepository } from '../../src/modules/submissions/submission.repository.js';
import { startPipeline } from '../../src/processing/pipeline.js';

test(
  'synthetic C++17 & Python submissions via HTTP -> BullMQ -> Native Judge (SANDBOX) -> pending review',
  { timeout: 140000 },
  async (t) => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(
      url.hostname === '127.0.0.1' &&
        /^\/worker_sandbox_[a-f0-9]{12}$/.test(url.pathname) &&
        !url.search &&
        Number(url.port) > 10000 &&
        process.env.APP_PROFILE === 'synthetic' &&
        process.env.WORKER_MODE === 'SANDBOX' &&
        Boolean(process.env.JUDGE_URL) &&
        Boolean(process.env.JUDGE_API_KEY)
    );

    const db = new PrismaClient();
    t.after(() => db.$disconnect());
    assert.equal(await db.users.count(), 0);

    const now = new Date();
    const epoch = process.env.DEPLOYMENT_EPOCH!;
    const lecturer = randomUUID();
    const cppStudent = randomUUID();
    const pyStudent = randomUUID();
    const cppAssignmentId = randomUUID();
    const pyAssignmentId = randomUUID();
    const cppRubricId = randomUUID();
    const pyRubricId = randomUUID();

    await db.users.createMany({
      data: [lecturer, cppStudent, pyStudent].map((id, idx) => ({
        id,
        role: idx === 0 ? 'LECTURER' : 'STUDENT',
        username: id,
        student_code: id,
        display_name: idx === 0 ? 'Synthetic Lecturer' : idx === 1 ? 'Synthetic CPP' : 'Synthetic Python',
        password_hash: 'unused',
        is_active: true,
        created_at: now
      }))
    });

    await db.assignments.createMany({
      data: [
        {
          id: cppAssignmentId,
          lecturer_id: lecturer,
          language: 'cpp',
          title: 'Sandbox E2E C++17',
          statement: 'Read two integers and print their sum.',
          status: 'OPEN',
          opened_at: now,
          created_at: now,
          updated_at: now,
          deadline_at: new Date(Date.now() + 600000)
        },
        {
          id: pyAssignmentId,
          lecturer_id: lecturer,
          language: 'python',
          title: 'Sandbox E2E Python',
          statement: 'Read two integers and print their sum.',
          status: 'OPEN',
          opened_at: now,
          created_at: now,
          updated_at: now,
          deadline_at: new Date(Date.now() + 600000)
        }
      ]
    });

    await db.assignmentMembers.createMany({
      data: [
        {
          id: randomUUID(),
          assignment_id: cppAssignmentId,
          student_id: cppStudent,
          added_by: lecturer,
          joined_at: now,
          join_method: 'LECTURER'
        },
        {
          id: randomUUID(),
          assignment_id: pyAssignmentId,
          student_id: pyStudent,
          added_by: lecturer,
          joined_at: now,
          join_method: 'LECTURER'
        }
      ]
    });

    await db.testCases.createMany({
      data: [
        {
          id: randomUUID(),
          assignment_id: cppAssignmentId,
          ordinal: 1,
          input_text: '1 2',
          expected_output: '3',
          is_public: true,
          created_at: now
        },
        {
          id: randomUUID(),
          assignment_id: pyAssignmentId,
          ordinal: 1,
          input_text: '1 2',
          expected_output: '3',
          is_public: true,
          created_at: now
        }
      ]
    });

    await db.rubrics.createMany({
      data: [
        { id: cppRubricId, assignment_id: cppAssignmentId, version: 1, total_max: '10.00', created_at: now },
        { id: pyRubricId, assignment_id: pyAssignmentId, version: 1, total_max: '10.00', created_at: now }
      ]
    });

    await db.rubricCriteria.createMany({
      data: [cppRubricId, pyRubricId].flatMap((rubric_id) =>
        ['correctness', 'style'].map((key, i) => ({
          id: randomUUID(),
          rubric_id,
          criterion_key: key,
          label: key,
          description: key,
          max_score: '5.00',
          ordinal: i + 1
        }))
      )
    });

    const config = {
      jwtSecret: randomUUID(),
      jwtIssuer: 'test',
      jwtAudience: 'test',
      revocations: {
        async isRevoked() {
          return false;
        },
        async revoke() {}
      }
    };

    const repo = submissionRepository(db, { capacity: 10, epoch });
    const server = createApp(
      { findByUsername: async () => null, findById: (id) => db.users.findUnique({ where: { id } }) },
      config,
      undefined,
      repo
    ).listen(0, '127.0.0.1');
    t.after(() => {
      server.close();
    });
    await once(server, 'listening');
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');

    const cppFixture = [
      '#include <iostream>',
      'using namespace std;',
      '',
      'int main() {',
      '    int a, b;',
      '    cin >> a >> b;',
      "    cout << a + b << '\\n';",
      '    return 0;',
      '}',
      ''
    ].join('\n');

    const pyFixture = [
      'a, b = map(int, input().split())',
      'print(a + b)',
      ''
    ].join('\n');

    const submit = async (subject: string, assignmentId: string, filename: string, code: string) => {
      const token = jwt.sign({}, config.jwtSecret, {
        subject,
        issuer: 'test',
        audience: 'test',
        expiresIn: 180
      });
      const form = new FormData();
      form.append('file', new Blob([code]), filename);
      const res: Response = await fetch(
        'http://127.0.0.1:' + addr.port + '/api/v1/assignments/' + assignmentId + '/submissions',
        { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form }
      );
      assert.equal(res.status, 201);
      return { token, body: await res.json() };
    };

    const cppSub = await submit(cppStudent, cppAssignmentId, 'solution.cpp', cppFixture);
    const pySub = await submit(pyStudent, pyAssignmentId, 'solution.py', pyFixture);
    assert.equal(await db.jobs.count({ where: { state: 'PENDING_DISPATCH' } }), 4);

    async function waitForStage(stage: 'STATIC' | 'ASSESS', expectedCount: number) {
      for (let i = 0; i < 100; i++) {
        const failed = await db.jobs.findMany({
          where: { state: 'FAILED' },
          select: { stage: true, state: true, attempts_used: true, last_error_code: true }
        });
        assert.deepEqual(failed, []);
        if ((await db.jobs.count({ where: { stage, state: 'SUCCEEDED' } })) === expectedCount) return;
        await delay(500);
      }
      assert.fail(
        JSON.stringify(
          await db.jobs.findMany({
            select: { stage: true, state: true, attempts_used: true, last_error_code: true }
          })
        )
      );
    }

    let stop = await startPipeline();
    try {
      await waitForStage('STATIC', 2);
      await stop();

      await db.assignments.updateMany({
        where: { id: { in: [cppAssignmentId, pyAssignmentId] } },
        data: { deadline_at: new Date(Date.now() - 2000) }
      });

      stop = await startPipeline();
      await waitForStage('ASSESS', 2);
      await delay(2300);

      const finalJobs = await db.jobs.findMany({
        orderBy: [{ stage: 'asc' }, { created_at: 'asc' }],
        select: {
          id: true,
          stage: true,
          state: true,
          generation: true,
          attempts_used: true,
          fencing_token: true,
          submission_id: true,
          scan_batch_id: true,
          execution_epoch: true,
          last_error_code: true
        }
      });
      assert.equal(finalJobs.length, 8);
      assert.ok(finalJobs.every((j) => j.state === 'SUCCEEDED' && j.execution_epoch === epoch));

      const sandboxRows = await db.sandboxResults.findMany({
        orderBy: { completed_at: 'asc' },
        select: {
          id: true,
          submission_id: true,
          source_sha256: true,
          judge_version: true,
          test_set_hash: true,
          verdict: true,
          passed_count: true,
          total_count: true,
          correctness_score: true,
          runtime_ms: true,
          memory_kib: true
        }
      });
      assert.equal(sandboxRows.length, 2);
      for (const r of sandboxRows) {
        assert.equal(r.verdict, 'AC');
        assert.equal(r.passed_count, 1);
        assert.equal(r.total_count, 1);
        assert.equal(r.correctness_score.toFixed(2), '5.00');
        assert.ok(r.judge_version.length > 0 && !r.judge_version.startsWith('mock-'));
      }

      const metricRows = await db.codeMetrics.findMany({
        orderBy: { completed_at: 'asc' },
        select: {
          id: true,
          submission_id: true,
          source_sha256: true,
          analysis_version: true,
          parse_status: true,
          loc: true,
          function_count: true,
          max_loop_depth: true
        }
      });
      assert.equal(metricRows.length, 2);
      assert.ok(metricRows.every((m) => m.parse_status === 'OK'));

      for (const item of [
        { token: cppSub.token, assignmentId: cppAssignmentId },
        { token: pySub.token, assignmentId: pyAssignmentId }
      ]) {
        const statusRes: Response = await fetch(
          'http://127.0.0.1:' + addr.port + '/api/v1/assignments/' + item.assignmentId + '/submissions/me',
          { headers: { Authorization: 'Bearer ' + item.token } }
        );
        assert.equal(statusRes.status, 200);
        const { data } = await statusRes.json();
        assert.equal(data.processing_status, 'PENDING_REVIEW');
        assert.equal(data.result, null);
      }

      const evalRows = await db.evaluations.findMany({
        orderBy: { validated_at: 'asc' },
        select: {
          id: true,
          submission_id: true,
          publication_status: true,
          provider: true,
          ai_score: true,
          plagiarism_flag: true,
          evidence_hash: true
        }
      });
      assert.equal(evalRows.length, 2);
      assert.ok(evalRows.every((e) => e.publication_status === 'PENDING_REVIEW'));

      console.log('=== SANDBOX E2E DB EVIDENCE ===');
      console.log('Deployment Epoch:', epoch);
      console.log('Jobs (8/8 SUCCEEDED):', JSON.stringify(finalJobs.map((j) => ({ ...j, fencing_token: j.fencing_token.toString() }))));
      console.log('SandboxResults (C++17 & Python AC):', JSON.stringify(sandboxRows.map((r) => ({ ...r, correctness_score: r.correctness_score.toFixed(2), runtime_ms: r.runtime_ms === null ? null : Number(r.runtime_ms), memory_kib: r.memory_kib === null ? null : Number(r.memory_kib) }))));
      console.log('CodeMetrics (Static OK):', JSON.stringify(metricRows));
      console.log('Evaluations (PENDING_REVIEW):', JSON.stringify(evalRows.map((e) => ({ ...e, ai_score: e.ai_score.toFixed(2) }))));
      console.log('2 HTTP 201 (C++17 & Python) | 8 jobs SUCCEEDED | 2 AC | 2 Static OK | 2 PENDING_REVIEW');
    } finally {
      await stop();
    }
  }
);

