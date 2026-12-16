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
import { claim, finish, recover } from '../../src/processing/jobs.js';
import { delivery, queueFor } from '../../src/processing/policy.js';

test(
  'synthetic submissions via HTTP -> BullMQ -> mock services -> pending review',
  { timeout: 100000 },
  async (t) => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(
      url.hostname === '127.0.0.1' &&
        /^\/worker_test_[a-f0-9]{12}$/.test(url.pathname) &&
        !url.search &&
        Number(url.port) > 10000 &&
        process.env.APP_PROFILE === 'synthetic' &&
        process.env.WORKER_MODE === 'MOCK'
    );
    const db = new PrismaClient();
    t.after(() => db.$disconnect());
    assert.equal(await db.users.count(), 0);
    const now = new Date(),
      epoch = process.env.DEPLOYMENT_EPOCH!;
    const ids = Array.from({ length: 4 }, () => randomUUID());
    const lecturer = ids.shift()!,
      assignment_id = randomUUID(),
      rubric_id = randomUUID();
    await db.users.createMany({
      data: [lecturer, ...ids].map((id) => ({
        id,
        role: id === lecturer ? 'LECTURER' : 'STUDENT',
        username: id,
        student_code: id,
        display_name: 'Synthetic',
        password_hash: 'unused',
        is_active: true,
        created_at: now
      }))
    });
    await db.assignments.create({
      data: {
        id: assignment_id,
        lecturer_id: lecturer,
        language: 'python',
        title: 'Mock',
        statement: 'Add two numbers.',
        status: 'OPEN',
        opened_at: now,
        created_at: now,
        updated_at: now,
        deadline_at: new Date(Date.now() + 600000)
      }
    });
    await db.assignmentMembers.createMany({
      data: ids.map((student_id) => ({
        id: randomUUID(),
        assignment_id,
        student_id,
        added_by: lecturer,
        joined_at: now,
        join_method: 'LECTURER'
      }))
    });
    await db.testCases.create({
      data: {
        id: randomUUID(),
        assignment_id,
        ordinal: 1,
        input_text: '1 2',
        expected_output: '3',
        is_public: true,
        created_at: now
      }
    });
    await db.rubrics.create({
      data: { id: rubric_id, assignment_id, version: 1, total_max: '10.00', created_at: now }
    });
    await db.rubricCriteria.createMany({
      data: ['correctness', 'style'].map((key, i) => ({
        id: randomUUID(),
        rubric_id,
        criterion_key: key,
        label: key,
        description: key,
        max_score: '5.00',
        ordinal: i + 1
      }))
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
    const tokens: string[] = [];
    for (const subject of ids) {
      const token = jwt.sign({}, config.jwtSecret, {
        subject,
        issuer: 'test',
        audience: 'test',
        expiresIn: 120
      });
      tokens.push(token);
      const form = new FormData();
      form.append(
        'file',
        new Blob([
          '# synthetic\n'.repeat(10) +
            'def add(left, right):\n    return left + right\n' +
            '# sample\n'.repeat(24)
        ]),
        'demo.py'
      );
      const res: Response = await fetch(
        'http://127.0.0.1:' + addr.port + '/api/v1/assignments/' + assignment_id + '/submissions',
        { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form }
      );
      assert.equal(res.status, 201);
    }
    assert.equal(await db.jobs.count({ where: { state: 'PENDING_DISPATCH' } }), 6);
    const seed = await db.jobs.findFirstOrThrow({ where: { stage: 'JUDGE' } });
    const msg = delivery(seed);
    assert.equal(await claim(db, randomUUID(), queueFor.JUDGE, msg), null);
    const lease = await claim(db, epoch, queueFor.JUDGE, msg);
    assert.ok(lease);
    assert.equal(await claim(db, epoch, queueFor.JUDGE, msg), null);
    await db.jobs.update({ where: { id: seed.id }, data: { lease_until: new Date(0) } });
    await recover(db, epoch);
    await assert.rejects(
      finish(db, lease, async () => assert.fail('stale write')),
      /LOST_LEASE/
    );
    assert.equal(await claim(db, epoch, queueFor.JUDGE, msg), null);
    async function waitFor(stage: 'STATIC' | 'ASSESS') {
      for (let i = 0; i < 80; i++) {
        const failed = await db.jobs.findMany({
          where: { state: 'FAILED' },
          select: { stage: true, last_error_code: true }
        });
        assert.deepEqual(failed, []);
        if ((await db.jobs.count({ where: { stage, state: 'SUCCEEDED' } })) === 3) return;
        await delay(500);
      }
      assert.fail(
        JSON.stringify(
          await db.jobs.findMany({ select: { stage: true, state: true, last_error_code: true } })
        )
      );
    }
    let stop = await startPipeline();
    try {
      await waitFor('STATIC');
      assert.equal(await db.jobs.count({ where: { stage: 'ASSESS' } }), 0);
      await stop();
      await db.assignments.update({
        where: { id: assignment_id },
        data: { deadline_at: new Date(Date.now() - 2000) }
      });
      stop = await startPipeline();
      for (let i = 0; i < 60 && !(await db.scanAttempts.count({ where: { status: 'PROCESSING' } })); i++)
        await delay(300);
      const scan = await db.scanAttempts.findFirstOrThrow({ where: { status: 'PROCESSING' } });
      assert.ok(scan.remote_scan_id);
      await stop();
      stop = await startPipeline();
      if (process.env.WORKER_TEST_CASE === 'drop_member') {
        for (let i = 0; i < 60; i++) {
          if (await db.jobs.count({ where: { stage: 'SIMILARITY', state: 'FAILED' } })) break;
          await delay(500);
        }
        assert.equal(await db.jobs.count({ where: { stage: 'SIMILARITY', state: 'FAILED' } }), 1);
        assert.equal(await db.similarityResults.count(), 0);
        assert.equal(await db.jobs.count({ where: { stage: 'ASSESS' } }), 0);
        assert.equal(await db.evaluations.count(), 0);
        assert.equal(await db.scanAttempts.count({ where: { status: 'TECHNICAL_FAILED' } }), 1);
        console.log('Incomplete scan rejected | 0 similarity results | 0 ASSESS | 0 evaluations');
        return;
      }
      await waitFor('ASSESS');
      await delay(2300);
      assert.equal(await db.jobs.count({ where: { state: 'SUCCEEDED' } }), 10);
      assert.equal(await db.similarityResults.count(), 3);
      assert.equal(await db.scanAttempts.count(), 1);
      assert.equal((await db.scanAttempts.findFirstOrThrow()).remote_scan_id, scan.remote_scan_id);
      for (const token of tokens) {
        const status: Response = await fetch(
          'http://127.0.0.1:' + addr.port + '/api/v1/assignments/' + assignment_id + '/submissions/me',
          { headers: { Authorization: 'Bearer ' + token } }
        );
        assert.equal(status.status, 200);
        const { data } = await status.json();
        assert.equal(data.processing_status, 'PENDING_REVIEW');
        assert.equal(data.result, null);
        assert.doesNotMatch(JSON.stringify(data), /expected_answer|ai_score|source_code/);
      }
      assert.equal(await db.criterionScores.count(), 6);
      assert.equal(await db.vivaQuestions.count(), 2);
      const rows = await db.evaluations.findMany();
      assert.equal(rows.length, 3);
      for (const r of rows) {
        assert.equal(r.publication_status, 'PENDING_REVIEW');
        assert.equal(r.provider, 'MOCK');
        assert.equal(r.final_score, null);
        assert.equal(r.ai_score.toFixed(2), '8.00');
      }
      assert.equal(rows.filter((r) => r.plagiarism_flag).length, 1);
      console.log('3 HTTP 201 | 10 jobs | 3 evaluations | 6 criteria | 2 Viva | 0 published');
    } finally {
      await stop();
    }
  }
);
