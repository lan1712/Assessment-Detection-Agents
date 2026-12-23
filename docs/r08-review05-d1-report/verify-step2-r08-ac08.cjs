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
      name: 'verify-step2-r08',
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

    // Seed dữ liệu synthetic: 1 GV, 2 SV, 1 đề duyệt, 3 lần giao (d_a có bài, d_b đang mở riêng, d_empty rỗng)
    await db.batch([
      db.prepare("INSERT INTO demo_slots VALUES ('gv','LECTURER',hex(zeroblob(32)))"),
      db.prepare("INSERT INTO demo_users VALUES ('t1','gv','GV Demo',NULL)"),
      db.prepare("INSERT INTO demo_slots VALUES ('sv1','STUDENT',?)").bind(sha256('k1')),
      db.prepare("INSERT INTO demo_slots VALUES ('sv2','STUDENT',?)").bind(sha256('k2')),
      db.prepare("INSERT INTO demo_users VALUES ('s1','sv1','SV 1','0001')"),
      db.prepare("INSERT INTO demo_users VALUES ('s2','sv2','SV 2','0002')"),
      db.prepare("INSERT INTO classes(id,lecturer_id,name) VALUES ('c1','t1','Lop R08')"),
      db.prepare("INSERT INTO assessments VALUES ('a1','t1')"),
      db.prepare("INSERT INTO revisions VALUES ('r1','a1',1,'De R08','Mo ta','TEXT',NULL)"),
      db.prepare("INSERT INTO languages VALUES ('r1','python','python3','print(1)','[]')"),
      db.prepare("INSERT INTO criteria VALUES ('r1','c','Rubric',1000,1)"),
      db.prepare("INSERT INTO tests VALUES ('t1','r1',1,'PUBLIC','1','1','MOCK',1,1)"),
      db.prepare("UPDATE revisions SET approved_at=unixepoch() WHERE id='r1'"),
      db.prepare("INSERT INTO deliveries VALUES ('d_a','c1','r1',?,?, 'AUTO','OPEN',0,NULL)").bind(now - 600, now + 600),
      db.prepare("INSERT INTO deliveries VALUES ('d_b','c1','r1',?,?, 'MANUAL','OPEN',0,NULL)").bind(now - 600, now + 600),
      db.prepare("INSERT INTO deliveries VALUES ('d_empty','c1','r1',?,?, 'MANUAL','OPEN',0,NULL)").bind(now - 600, now + 600),
      db.prepare("INSERT INTO recipients VALUES ('d_a','s1','CLASS'),('d_a','s2','CLASS')"),
      db.prepare("INSERT INTO recipients VALUES ('d_b','s1','CLASS')"),
      db.prepare("INSERT INTO recipients VALUES ('d_empty','s1','CLASS')"),
      db.prepare("INSERT INTO submissions VALUES ('sub1','d_a','s1','r1','python','print(1)',?,unixepoch())").bind(sha256('s1')),
      db.prepare("INSERT INTO submissions VALUES ('sub2','d_a','s2','r1','python','print(2)',?,unixepoch())").bind(sha256('s2')),
    ]);

    // [1] Sai revision (giả lập có bài mới sau khi mở hộp xác nhận) -> 0 dòng
    const revA = await db.prepare("SELECT revision FROM deliveries WHERE id='d_a'").first('revision');
    const staleRes = await db.prepare(closeSql)
      .bind('batch-stale', 'd_a', revA - 1, sha256('snap'), 'GRADE_NOW', 't1')
      .all();
    assert.equal(staleRes.results.length, 0);
    console.log('PASS [1] Stale revision blocked (0 rows returned, no batch created)');

    // [2] Lớp trống (d_empty) -> 0 dòng, không tạo đợt rỗng
    const revEmpty = await db.prepare("SELECT revision FROM deliveries WHERE id='d_empty'").first('revision');
    const emptyRes = await db.prepare(closeSql)
      .bind('batch-empty', 'd_empty', revEmpty, sha256('empty'), 'GRADE_NOW', 't1')
      .all();
    assert.equal(emptyRes.results.length, 0);
    console.log('PASS [2] Empty delivery blocked (no empty batch created)');

    // [3] Bấm trùng 2 lần (Grade Now cạnh tranh song song) -> chỉ 1 đợt thắng
    const t0 = performance.now();
    const [r1, r2] = await Promise.all([
      db.prepare(closeSql).bind('batch-a-1', 'd_a', revA, sha256('snap-a'), 'GRADE_NOW', 't1').all(),
      db.prepare(closeSql).bind('batch-a-2', 'd_a', revA, sha256('snap-a'), 'GRADE_NOW', 't1').all(),
    ]);
    const closeMs = (performance.now() - t0).toFixed(2);
    const winners = [...r1.results, ...r2.results];
    assert.equal(winners.length, 1, 'Only one close attempt may succeed');
    const winningBatchId = winners[0].batch_id;
    const batchCount = await db.prepare("SELECT count(*) n FROM batches WHERE delivery_id='d_a'").first('n');
    const frozenCount = await db.prepare("SELECT count(*) n FROM frozen WHERE batch_id=?").bind(winningBatchId).first('n');
    assert.equal(batchCount, 1);
    assert.equal(frozenCount, 2);
    console.log(`PASS [3] Concurrent Grade Now created 1 batch (${winningBatchId}), frozen=2, ${closeMs}ms, meta1=`, r1.meta, 'meta2=', r2.meta);

    // [4] Cô lập lần giao: d_a đã đóng (từ chối bài mới), d_b vẫn nộp bình thường
    await assert.rejects(
      db.prepare("INSERT INTO submissions VALUES ('sub-late','d_a','s1','r1','python','print(9)',?,unixepoch())").bind(sha256('late')).run(),
      /WINDOW_CLOSED/i
    );
    await db.prepare("INSERT INTO submissions VALUES ('sub-b1','d_b','s1','r1','python','print(1)',?,unixepoch())").bind(sha256('b1')).run();
    console.log('PASS [4] Isolation intact: d_a rejects late submission, d_b still accepts');

    // [5] Kiểm chứng 04-auto.review.sql (chạy không lỗi và đo meta)
    const tAuto = performance.now();
    const autoRes = await db.prepare(autoSql).run();
    const autoMs = (performance.now() - tAuto).toFixed(2);
    assert.equal(autoRes.meta.changes, 0);
    console.log(`PASS [5] 04-auto.review.sql executed cleanly in ${autoMs}ms, meta=`, autoRes.meta);

    console.log('STEP 2 PASS: R08 & Review 05 core D1 guards verified.');
  } finally {
    await mf.dispose();
  }
}

run().catch(e => {
  console.error('STEP 2 FAIL:', e.message);
  process.exitCode = 1;
});