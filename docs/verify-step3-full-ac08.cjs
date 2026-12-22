const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

async function run() {
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [{
      name: 'verify-step3-full',
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: ['DB'],
    }],
    d1Persist: false,
    host: '127.0.0.1',
  }));

  try {
    const db = await mf.getD1Database('DB');
    const loadSql = (file) => fs.readFileSync(file, 'utf8').replace(/^--.*$/gm, '').trim();

    // Náº¡p ná»n 00 -> 01 -> 02
    const runSplit = async (sql) => {
      const stmts = sql.split(/;\s*(?:\r?\n|$)/).map(s => s.trim()).filter(Boolean);
      await db.batch(stmts.map(s => db.prepare(s)));
    };
    await runSplit(loadSql('00-staging.sql'));
    await runSplit(loadSql('01-domain.review.sql'));
    const guards = loadSql('02-guards.review.sql').split(/\r?\n(?=CREATE\s+TRIGGER\b)/i).map(s => s.trim()).filter(Boolean);
    await db.batch(guards.map(s => db.prepare(s)));

    const closeSql = loadSql('03-close.review.sql');
    const jobsReadSql = loadSql('05-jobs.review.sql');
    const now = Math.floor(Date.now() / 1000);

    // Seed dá»¯ liá»‡u synthetic (d1 Ä‘ang má»Ÿ háº¡n now + 600 Ä‘á»ƒ ná»™p bÃ i há»£p lá»‡)
    await db.batch([
      db.prepare("INSERT INTO demo_slots VALUES ('gv','LECTURER',hex(zeroblob(32)))"),
      db.prepare("INSERT INTO demo_users VALUES ('t1','gv','GV Demo',NULL)"),
      db.prepare("INSERT INTO demo_slots VALUES ('sv1','STUDENT',?)").bind(sha256('k1')),
      db.prepare("INSERT INTO demo_users VALUES ('s1','sv1','SV 1','0001')"),
      db.prepare("INSERT INTO classes(id,lecturer_id,name) VALUES ('c1','t1','Lop Full AC08')"),
      db.prepare("INSERT INTO assessments VALUES ('a1','t1')"),
      db.prepare("INSERT INTO revisions VALUES ('r1','a1',1,'De Full','Mo ta','TEXT',NULL)"),
      db.prepare("INSERT INTO languages VALUES ('r1','python','python3','print(1)','[]')"),
      db.prepare("INSERT INTO criteria VALUES ('r1','c','Rubric',1000,1)"),
      db.prepare("INSERT INTO tests VALUES ('t1','r1',1,'PUBLIC','1','1','MOCK',1,1)"),
      db.prepare("UPDATE revisions SET approved_at=unixepoch() WHERE id='r1'"),
      db.prepare("INSERT INTO deliveries VALUES ('d1','c1','r1',?,?, 'AUTO','OPEN',0,NULL)").bind(now - 600, now + 600),
      db.prepare("INSERT INTO recipients VALUES ('d1','s1','CLASS')"),
      db.prepare("INSERT INTO submissions VALUES ('sub1','d1','s1','r1','python','print(1)',?,unixepoch())").bind(sha256('s1')),
    ]);

    // [1] Lá»—i giá»¯a batch: rollback toÃ n bá»™, khÃ´ng táº¡o Ä‘á»£t dá»Ÿ dang
    const rev1 = await db.prepare("SELECT revision FROM deliveries WHERE id='d1'").first('revision');
    await assert.rejects(
      db.batch([
        db.prepare(closeSql).bind('batch-rollback', 'd1', rev1, sha256('snap'), 'GRADE_NOW', 't1'),
        // Lá»—i cá»‘ Ã½ vi pháº¡m UNIQUE(id)
        db.prepare("INSERT INTO batches(id,delivery_id,reason,closed_at,snapshot_hash,accepted_count) VALUES ('batch-rollback','d1','GRADE_NOW',unixepoch(),?,1)").bind(sha256('dup')),
      ])
    );
    const d1Status = await db.prepare("SELECT status FROM deliveries WHERE id='d1'").first('status');
    const bCountAfterFail = await db.prepare("SELECT count(*) n FROM batches WHERE delivery_id='d1'").first('n');
    assert.equal(d1Status, 'OPEN');
    assert.equal(bCountAfterFail, 0);
    console.log('PASS [1] Mid-batch failure rolled back cleanly (status=OPEN, batches=0)');

    // [2] Chá»‘t Ä‘á»£t thÃ nh cÃ´ng (GRADE_NOW)
    const schedClose = await db.prepare(closeSql)
      .bind('batch-auto-1', 'd1', rev1, sha256('snap-ok'), 'GRADE_NOW', 't1')
      .all();
    assert.equal(schedClose.results.length, 1);
    console.log('PASS [2] Close succeeded (batch-auto-1), meta=', schedClose.meta);

    // [3] Lease expiration & fencing token (chá»‘ng káº¿t quáº£ cÅ© tráº£ muá»™n)
    await db.prepare(
      "INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,attempts,max_attempts,fence,lease_until,lease_owner) VALUES ('j_a1','ASSESS:sub1',1,'ASSESS','sub1','RUNNING',0,1,3,1,?,'worker-a')"
    ).bind(now - 10).run(); // ÄÃ£ háº¿t háº¡n lease 10s trÆ°á»›c

    // Worker B phÃ¡t hiá»‡n lease háº¿t háº¡n -> giÃ nh láº¡i job (tÄƒng fence lÃªn 2)
    const reclaim = await db.prepare(
      "UPDATE jobs SET fence=fence+1, lease_owner='worker-b', lease_until=?, attempts=attempts+1 WHERE id='j_a1' AND state='RUNNING' AND lease_until<=?"
    ).bind(now + 60, now).run();
    assert.equal(reclaim.meta.changes, 1);

    // Worker A (cÅ©, fence=1) tráº£ káº¿t quáº£ muá»™n -> pháº£i bá»‹ cháº·n (0 dÃ²ng Ä‘á»•i)
    const staleWrite = await db.prepare(
      "UPDATE jobs SET state='SUCCEEDED', result_hash=?, lease_until=NULL, lease_owner=NULL WHERE id='j_a1' AND state='RUNNING' AND fence=1 AND lease_owner='worker-a'"
    ).bind(sha256('stale-result')).run();
    assert.equal(staleWrite.meta.changes, 0);

    // Worker B (má»›i, fence=2) ghi káº¿t quáº£ há»£p lá»‡ -> thÃ nh cÃ´ng
    const validWrite = await db.prepare(
      "UPDATE jobs SET state='SUCCEEDED', result_hash=?, lease_until=NULL, lease_owner=NULL WHERE id='j_a1' AND state='RUNNING' AND fence=2 AND lease_owner='worker-b'"
    ).bind(sha256('valid-result')).run();
    assert.equal(validWrite.meta.changes, 1);
    console.log('PASS [3] Lease expired -> reclaimed (fence=2), stale write blocked (changes=0), valid write succeeded');

    // [4] AI_OUTCOME_UNKNOWN -> pháº£i BLOCKED, khÃ´ng tá»± quay vá» QUEUED (trÃ¡nh gá»i láº¡i AI)
    await assert.rejects(
      db.prepare(
        "INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,attempts,max_attempts,error_code) VALUES ('j_bad','ASSESS:sub1',2,'ASSESS','sub1','QUEUED',0,1,3,'AI_OUTCOME_UNKNOWN')"
      ).run(),
      /CHECK/i
    );
    await db.prepare(
      "INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,attempts,max_attempts,error_code) VALUES ('j_blocked','ASSESS:sub1',2,'ASSESS','sub1','BLOCKED',0,1,3,'AI_OUTCOME_UNKNOWN')"
    ).run();
    console.log('PASS [4] AI_OUTCOME_UNKNOWN prevented from re-queueing and parked as BLOCKED');

    // [5] Kiá»ƒm chá»©ng 05-jobs.review.sql chá»‰ tráº£ tháº¿ há»‡ má»›i nháº¥t (generation=2)
    const tRead = performance.now();
    const readRes = await db.prepare(jobsReadSql)
      .bind('t1', 'd1', null, null, null, '', '', 50)
      .all();
    const readMs = (performance.now() - tRead).toFixed(2);
    assert.equal(readRes.results.length, 1);
    assert.equal(readRes.results[0].job_id, 'j_blocked');
    assert.equal(readRes.results[0].generation, 2);
    console.log(`PASS [5] 05-jobs.review.sql returned latest generation only (gen=2) in ${readMs}ms, meta=`, readRes.meta);

    console.log('STEP 3 PASS: Full AC08 synthetic suite verified.');
  } finally {
    await mf.dispose();
  }
}

run().catch(e => {
  console.error('STEP 3 FAIL:', e.message);
  process.exitCode = 1;
});