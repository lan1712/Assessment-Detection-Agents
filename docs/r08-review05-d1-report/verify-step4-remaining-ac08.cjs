const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const fs = require('node:fs');
const path = require('node:path');
const reviewDir = path.resolve(__dirname, '../v1.4/review05');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

async function run() {
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [{
      name: 'verify-step4-remaining',
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: ['DB'],
    }],
    d1Persist: false,
    host: '127.0.0.1',
  }));

  try {
    const db = await mf.getD1Database('DB');
    const loadSql = (file) => fs.readFileSync(path.join(reviewDir, file), 'utf8').replace(/^--.*$/gm, '').trim();

    // Nạp nền 00 -> 01 -> 02
    const runSplit = async (sql) => {
      const stmts = sql.split(/;\s*(?:\r?\n|$)/).map(s => s.trim()).filter(Boolean);
      await db.batch(stmts.map(s => db.prepare(s)));
    };
    await runSplit(loadSql('00-staging.sql'));
    await runSplit(loadSql('01-domain.review.sql'));
    const guards = loadSql('02-guards.review.sql').split(/\r?\n(?=CREATE\s+TRIGGER\b)/i).map(s => s.trim()).filter(Boolean);
    await db.batch(guards.map(s => db.prepare(s)));

    const closeSql = loadSql('03-close.review.sql');
    const autoSql = loadSql('04-auto.review.sql');
    const now = Math.floor(Date.now() / 1000);

    // Seed GV + Lớp + Đề đã duyệt
    await db.batch([
      db.prepare("INSERT INTO demo_slots VALUES ('gv','LECTURER',hex(zeroblob(32)))"),
      db.prepare("INSERT INTO demo_users VALUES ('t1','gv','GV Demo',NULL)"),
      db.prepare("INSERT INTO classes(id,lecturer_id,name) VALUES ('c1','t1','Lop Step4 AC08')"),
      db.prepare("INSERT INTO assessments VALUES ('a1','t1')"),
      db.prepare("INSERT INTO revisions VALUES ('r1','a1',1,'De Step4','Mo ta','TEXT',NULL)"),
      db.prepare("INSERT INTO languages VALUES ('r1','python','python3','print(1)','[]')"),
      db.prepare("INSERT INTO criteria VALUES ('r1','c','Rubric',1000,1)"),
      db.prepare("INSERT INTO tests VALUES ('t1','r1',1,'PUBLIC','1','1','MOCK',1,1)"),
      db.prepare("UPDATE revisions SET approved_at=unixepoch() WHERE id='r1'"),
    ]);

    // [1] Đổi hạn trước khi chốt (guard_schedule)
    await db.prepare("INSERT INTO deliveries VALUES ('d_sched','c1','r1',?,?, 'AUTO','OPEN',0,NULL)")
      .bind(now - 600, now + 600).run();

    // Không tăng revision -> bị chặn
    await assert.rejects(
      db.prepare("UPDATE deliveries SET deadline_at=? WHERE id='d_sched'").bind(now + 1200).run(),
      /STALE_SCHEDULE/i
    );
    // Tăng revision hợp lệ khi còn hạn -> thành công
    const updOk = await db.prepare("UPDATE deliveries SET deadline_at=?, revision=revision+1 WHERE id='d_sched' AND revision=0")
      .bind(now + 1200).run();
    assert.equal(updOk.meta.changes, 1);
    console.log('PASS [1] Reschedule before close works with revision+1, blocks without revision bump');

    // [2] Lịch trùng nút bấm (GRADE_NOW vs AUTO song song)
    await db.prepare("INSERT INTO demo_slots VALUES ('sv_r1','STUDENT',?)").bind(sha256('kr1')).run();
    await db.prepare("INSERT INTO demo_users VALUES ('s_r1','sv_r1','SV Race 1','R001')").run();
    await db.prepare("INSERT INTO deliveries VALUES ('d_race','c1','r1',?,?, 'AUTO','OPEN',0,NULL)")
      .bind(now - 60, now + 600).run();
    await db.prepare("INSERT INTO recipients VALUES ('d_race','s_r1','CLASS')").run();
    await db.prepare("INSERT INTO submissions VALUES ('sub_r1','d_race','s_r1','r1','python','print(1)',?,unixepoch())")
      .bind(sha256('race1')).run();

    // Move the deadline after seeding, as in the canonical Review 05 D1 test.
    await db.prepare("UPDATE deliveries SET deadline_at=unixepoch()-1, revision=revision+1 WHERE id='d_race'").run();
    const revRace = await db.prepare("SELECT revision FROM deliveries WHERE id='d_race'").first('revision');

    const [btnRes, autoCloseRes] = await Promise.all([
      db.prepare(closeSql).bind('batch-btn', 'd_race', revRace, sha256('snap-r'), 'GRADE_NOW', 't1').all(),
      db.prepare(closeSql).bind('batch-auto', 'd_race', revRace, sha256('snap-r'), 'AUTO', null).all(),
    ]);
    const raceWinners = [...btnRes.results, ...autoCloseRes.results];
    assert.equal(raceWinners.length, 1, 'Only one of GRADE_NOW or AUTO may win');
    const raceBatchCount = await db.prepare("SELECT count(*) n FROM batches WHERE delivery_id='d_race'").first('n');
    assert.equal(raceBatchCount, 1);
    console.log(`PASS [2] GRADE_NOW vs AUTO race created exactly 1 batch (${raceWinners[0].batch_id})`);

    // [3] 04-auto.review.sql với 55 ứng viên hợp lệ -> kiểm chứng LIMIT 50 (50 -> 5 -> 0)
    const d55Deadline = Math.floor(Date.now() / 1000) + 600;
    const setup55 = [
      db.prepare("INSERT INTO deliveries VALUES ('d_55','c1','r1',?,?, 'AUTO','OPEN',0,NULL)")
        .bind(d55Deadline - 1200, d55Deadline),
    ];
    for (let i = 1; i <= 55; i++) {
      const code = String(i).padStart(4, '0');
      setup55.push(
        db.prepare("INSERT INTO demo_slots VALUES (?,'STUDENT',?)").bind(`sv${i}`, sha256(`k-${i}`)),
        db.prepare("INSERT INTO demo_users VALUES (?,?,?,?)").bind(`s${i}`, `sv${i}`, `SV ${i}`, code),
        db.prepare("INSERT INTO recipients VALUES ('d_55',?,'CLASS')").bind(`s${i}`),
        db.prepare("INSERT INTO submissions VALUES (?,'d_55',?,'r1','python','print(1)',?,unixepoch())")
          .bind(`sub55_${i}`, `s${i}`, sha256(`src-${i}`)),
      );
    }
    await db.batch(setup55);

    // Move the deadline after seeding, as in the canonical Review 05 D1 test.
    await db.prepare("UPDATE deliveries SET deadline_at=unixepoch()-1, revision=revision+1 WHERE id='d_55'").run();
    const rev55 = await db.prepare("SELECT revision FROM deliveries WHERE id='d_55'").first('revision');
    const close55 = await db.prepare(closeSql)
      .bind('batch_55', 'd_55', rev55, sha256('snap-55'), 'AUTO', null)
      .all();
    assert.equal(close55.results.length, 1);

    // Đánh dấu scan AVAILABLE và chèn evaluations + 3 jobs SUCCEEDED (JUDGE/STATIC/ASSESS) cho đủ 55 bài
    const evalStmts = [
      db.prepare("UPDATE scans SET availability='AVAILABLE', reason=NULL WHERE batch_id='batch_55' AND language='python'"),
    ];
    const hash64 = sha256('ok-evidence');
    for (let i = 1; i <= 55; i++) {
      const sid = `sub55_${i}`;
      evalStmts.push(
        db.prepare("INSERT INTO evaluations VALUES (?,0,900,'low','Good','[]',?,1,0)").bind(sid, hash64),
        db.prepare("INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,attempts,max_attempts,result_hash) VALUES (?,?,1,'JUDGE',?,'SUCCEEDED',0,1,3,?)")
          .bind(`jj_${i}`, `JUDGE:${sid}`, sid, hash64),
        db.prepare("INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,attempts,max_attempts,result_hash) VALUES (?,?,1,'STATIC',?,'SUCCEEDED',0,1,3,?)")
          .bind(`js_${i}`, `STATIC:${sid}`, sid, hash64),
        db.prepare("INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,attempts,max_attempts,result_hash) VALUES (?,?,1,'ASSESS',?,'SUCCEEDED',0,1,3,?)")
          .bind(`ja_${i}`, `ASSESS:${sid}`, sid, hash64),
      );
    }
    await db.batch(evalStmts);

    // Chạy 04-auto.review.sql 3 lần liên tiếp: 50 -> 5 -> 0
    const run1 = await db.prepare(autoSql).run();
    const run2 = await db.prepare(autoSql).run();
    const run3 = await db.prepare(autoSql).run();
    assert.equal(run1.meta.changes, 50, 'First batch must publish exactly 50');
    assert.equal(run2.meta.changes, 5, 'Second batch must publish remaining 5');
    assert.equal(run3.meta.changes, 0, 'Third batch must be idempotent (0)');
    console.log('PASS [3] 04-auto.review.sql LIMIT 50 verified (50 -> 5 -> 0)');
    console.log('  run1 meta:', run1.meta);
    console.log('  run2 meta:', run2.meta);
    console.log('  run3 meta:', run3.meta);

    console.log('STEP 4 PASS: All remaining AC08 D1 synthetic variants verified.');
  } finally {
    await mf.dispose();
  }
}

run().catch(e => {
  console.error('STEP 4 FAIL:', e.message);
  process.exitCode = 1;
});