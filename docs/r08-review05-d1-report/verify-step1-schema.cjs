const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const reviewDir = path.resolve(__dirname, '../v1.4/review05');

async function run() {
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [{
      name: 'verify-step1',
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: ['DB'],
    }],
    d1Persist: false,
    host: '127.0.0.1',
  }));

  try {
    const db = await mf.getD1Database('DB');

    const loadSql = (file) =>
      fs.readFileSync(path.join(reviewDir, file), 'utf8')
        .replace(/^--.*$/gm, '')
        .trim();

    // 1. Nạp 00-staging.sql & 01-domain.review.sql (tách theo dấu ;)
    const runStatements = async (sql) => {
      const stmts = sql.split(/;\s*(?:\r?\n|$)/).map(s => s.trim()).filter(Boolean);
      await db.batch(stmts.map(s => db.prepare(s)));
    };

    await runStatements(loadSql('00-staging.sql'));
    await runStatements(loadSql('01-domain.review.sql'));

    // 2. Nạp 02-guards.review.sql (trigger có dấu ; bên trong BEGIN...END nên tách theo CREATE TRIGGER)
    const guards = loadSql('02-guards.review.sql')
      .split(/\r?\n(?=CREATE\s+TRIGGER\b)/i)
      .map(s => s.trim())
      .filter(Boolean);
    await db.batch(guards.map(s => db.prepare(s)));

    const tables = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
    const views = await db.prepare("SELECT name FROM sqlite_master WHERE type='view' ORDER BY name").all();
    const triggers = await db.prepare("SELECT count(*) AS total FROM sqlite_master WHERE type='trigger'").first('total');

    assert.equal(tables.results.length, 24);
    assert.deepEqual(views.results.map(r => r.name), [
      'auto_eligible', 'current_publications', 'publication_candidates', 'waiting_deadline',
    ]);
    assert.equal(triggers, 39);
    console.log('TABLES:', tables.results.map(r => r.name));
    console.log('VIEWS:', views.results.map(r => r.name));
    console.log('TRIGGERS COUNT:', triggers);
    console.log('STEP 1 PASS: Schema & guards loaded cleanly.');
  } finally {
    await mf.dispose();
  }
}

run().catch(e => {
  console.error('STEP 1 FAIL:', e.message);
  process.exitCode = 1;
});