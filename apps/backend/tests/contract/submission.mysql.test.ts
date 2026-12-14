import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { PrismaClient, type Prisma } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app.js';
import { submissionRepository } from '../../src/modules/submissions/submission.repository.js';
import { createSubmissionService } from '../../src/modules/submissions/submission.service.js';

// Opt-in only. Use a fresh disposable database, never the shared development database.
test('Submission against disposable MySQL, synthetic only', async t => {
  const url = new URL(process.env.SUBMISSION_TEST_URL ?? '');
  assert.ok(process.env.APP_PROFILE === 'synthetic' && url.protocol === 'mysql:' &&
    url.hostname === '127.0.0.1' && /^\/submission_test_[a-f0-9]{12}$/.test(url.pathname) &&
    !url.search && url.port && !['3306', '3307', '3308'].includes(url.port));
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  t.after(() => db.$disconnect());
  assert.equal(await db.users.count(), 0);
  const now = new Date();
  async function user(role: 'LECTURER' | 'STUDENT') {
    const id = randomUUID();
    return db.users.create({ data: { id, role, username: id, display_name: 'Synthetic', student_code: id,
      password_hash: 'unused', is_active: true, created_at: now } });
  }
  const lecturer = await user('LECTURER');
  const student = await user('STUDENT');
  const other = await user('STUDENT');
  async function assignment(language: 'python' | 'cpp' = 'python') {
    const id = randomUUID();
    const [clock] = await db.$queryRaw<{ now_db: Date }[]>`SELECT UTC_TIMESTAMP(3) AS now_db`;
    await db.assignments.create({ data: { id, language, lecturer_id: lecturer.id, title: 'Synthetic',
      statement: 'Synthetic', status: 'OPEN', deadline_at: new Date(clock!.now_db.getTime() + 3600000),
      created_at: now, updated_at: now, opened_at: now } });
    await db.assignmentMembers.createMany({ data: [student, other].map(actor => ({
      id: randomUUID(), assignment_id: id, student_id: actor.id, added_by: lecturer.id,
      joined_at: now, join_method: 'LECTURER' as const
    })) });
    return id;
  }
  const epoch = randomUUID();
  const repo = submissionRepository(db, { capacity: 1, epoch });
  const parts = [{ fieldName: 'file', filename: 'main.py', bytes: Buffer.from('# test\r\n') }];
  const service = createSubmissionService(repo, { maxFileBytes: 262144 });
  const config = { jwtSecret: randomUUID(), jwtIssuer: 'test', jwtAudience: 'test',
    revocations: { async isRevoked() { return false; }, async revoke() {} } };
  const server = createApp({ findByUsername: async () => null,
    findById: id => db.users.findUnique({ where: { id } }) }, config, undefined, repo).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const endpoint = (id: string) => 'http://127.0.0.1:' + address.port + '/api/v1/assignments/' + id + '/submissions';
  const headers = { Authorization: 'Bearer ' + jwt.sign({}, config.jwtSecret,
    { subject: student.id, issuer: 'test', audience: 'test', expiresIn: 3600 }) };
  await t.test('two HTTP submissions yield one receipt and two durable worker intents', async () => {
    const id = await assignment('cpp');
    const source = '// tiếng Việt\r\n';
    const post = () => {
      const body = new FormData();
      body.append('file', new Blob([source]), 'main.cpp');
      return fetch(endpoint(id), { method: 'POST', headers, body });
    };
    const responses = await Promise.all([post(), post()]);
    assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
    assert.equal((await responses.find(r => r.status === 409)!.json()).error.code, 'DUPLICATE_SUBMISSION');
    const receipt = await responses.find(r => r.status === 201)!.json();
    const rows = await db.submissions.findMany({ where: { assignment_id: id } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.id, receipt.data.id);
    assert.equal(rows[0]!.source_code, source);
    assert.equal(rows[0]!.source_sha256, createHash('sha256').update(source).digest('hex'));
    assert.equal(rows[0]!.byte_size, Buffer.byteLength(source));
    assert.equal(rows[0]!.student_id, student.id);
    // Simulate a worker reading committed intents by deployment, without running submitted code.
    const intents = await db.jobs.findMany({ where: { execution_epoch: epoch, state: 'PENDING_DISPATCH' } });
    assert.deepEqual(intents.map(j => j.stage).sort(), ['JUDGE', 'STATIC']);
    for (const job of intents) {
      assert.equal(job.submission_id, receipt.data.id);
      assert.equal(job.next_attempt_at?.getTime(), rows[0]!.accepted_at.getTime());
      assert.equal(job.job_key, job.stage + ':' + receipt.data.id + ':gen1');
      assert.equal(job.state, 'PENDING_DISPATCH');
      assert.equal(job.fencing_token, 0n);
      assert.equal(job.execution_epoch, epoch);
    }
    await db.assignments.update({ where: { id }, data: { status: 'CLOSED' } });
    const view = await (await fetch(endpoint(id) + '/me', { headers })).json();
    assert.deepEqual(view.data.submission, receipt.data);
    assert.equal(view.data.processing_status, 'ACCEPTED');
    assert.equal(view.data.result, null);
    assert.equal(view.data.sandbox, null);
    assert.equal(view.data.code_metrics, null);
    assert.equal(await repo.findSelf(id, other.id), null);
  });
  await t.test('capacity is checked under the assignment lock', async () => {
    const id = await assignment();
    const results = await Promise.allSettled([student, other].map(actor => service.submit(id, actor, parts)));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.ok(results.some(r => r.status === 'rejected' && r.reason.code === 'CAPACITY_REACHED'));
  });
  await t.test('cutoff committed between membership lookup and intake wins', async () => {
    const id = await assignment();
    let signalChecked!: () => void;
    const checked = new Promise<void>(resolve => { signalChecked = resolve; });
    const racing = createSubmissionService({
      ...repo,
      async findMemberLanguage(assignmentId, studentId) {
        return repo.findMemberLanguage(assignmentId, studentId).finally(signalChecked);
      }
    }, { maxFileBytes: 262144 });
    let outcome: Promise<void> | undefined;
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM assignments WHERE id = ${id} FOR UPDATE`;
      outcome = assert.rejects(racing.submit(id, student, parts), /DEADLINE_EXCEEDED/);
      await checked;
      await tx.$executeRaw`UPDATE assignments SET deadline_at = UTC_TIMESTAMP(3) WHERE id = ${id}`;
    });
    await outcome;
    assert.equal(await repo.findSelf(id, student.id), null);
  });
  await t.test('closed, expired, removed member and language change are rejected at write time', async () => {
    const id = await assignment();
    const input = { assignment_id: id, student_id: student.id, language: 'python' as const,
      original_filename: 'main.py', source_code: '#', byte_size: 1, source_sha256: 'a'.repeat(64) };
    await db.assignments.update({ where: { id }, data: { status: 'CLOSED' } });
    await assert.rejects(repo.acceptSelf(input), /ASSIGNMENT_CLOSED/);
    await db.assignments.update({ where: { id }, data: { status: 'OPEN', language: 'cpp' } });
    await assert.rejects(repo.acceptSelf(input), /INVALID_REQUEST/);
    await db.$executeRaw`UPDATE assignments SET language='python', deadline_at=UTC_TIMESTAMP(3) WHERE id=${id}`;
    await assert.rejects(repo.acceptSelf(input), /DEADLINE_EXCEEDED/);
    await db.assignmentMembers.deleteMany({ where: { assignment_id: id } });
    await assert.rejects(repo.acceptSelf(input), /ASSIGNMENT_NOT_FOUND/);
    assert.equal(await db.submissions.count({ where: { assignment_id: id } }), 0);
  });
  await t.test('failure after writing intents rolls back submission AND jobs', async () => {
    const id = await assignment();
    const before = await db.jobs.count();
    let inserted = 0;
    const failing = db.$extends({ query: { jobs: { async createMany({ args, query }) {
      inserted = (await query(args)).count;
      throw new Error('synthetic failure');
    } } } });
    const broken = submissionRepository(failing as unknown as PrismaClient, { capacity: 1, epoch });
    await assert.rejects(createSubmissionService(broken, { maxFileBytes: 262144 }).submit(id, student, parts), /SERVICE_UNAVAILABLE/);
    assert.equal(inserted, 2);
    assert.equal(await db.submissions.count({ where: { assignment_id: id } }), 0);
    assert.equal(await db.jobs.count(), before);
  });
  await t.test('lost commit response reconciles only a matching receipt and never retries', async () => {
    for (const committed of [true, false]) {
      const id = await assignment();
      let attempts = 0;
      const uncertain = new Proxy(db, {
        get(target, prop) {
          if (prop !== '$transaction') return Reflect.get(target, prop);
          return async (write: (tx: Prisma.TransactionClient) => Promise<unknown>) => {
            attempts++;
            await db.$transaction(async tx => {
              await write(tx);
              if (!committed) throw new Error('simulate disconnect before commit');
            });
            throw new Error('simulate disconnect after commit');
          };
        }
      });
      const repository = submissionRepository(uncertain, { capacity: 1, epoch });
      const result = createSubmissionService(repository, { maxFileBytes: 262144 }).submit(id, student, parts);
      if (committed) {
        const saved = await result;
        assert.equal(saved.id, (await repo.findSelf(id, student.id))?.id);
      } else {
        await assert.rejects(result, /COMMIT_UNKNOWN/);
        assert.equal(await repo.findSelf(id, student.id), null);
      }
      assert.equal(attempts, 1);
    }
  });
});
