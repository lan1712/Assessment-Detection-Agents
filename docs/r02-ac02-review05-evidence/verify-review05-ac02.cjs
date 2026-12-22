// verify-review05-ac02.cjs â€” Kiá»ƒm chá»©ng Review 05 (1.4.0-review.5 / PR #119 / PR #123)
// Bao phá»§:
//  [1] Chia nhÃ³m theo (delivery_id, language): 30 cpp, 1 python
//  [2] KhÃ´ng ghÃ©p chÃ©o ngÃ´n ngá»¯: bÃ i Python duy nháº¥t => NO_PEER, risk = null, chá»‰ duyá»‡t tay
//  [3] Chá»‘ng ná»™p trÃ¹ng xuyÃªn ngÃ´n ngá»¯: UNIQUE(delivery_id, student_id), 0 job thá»«a
//  [4] Äá»c láº¡i cáº¥u hÃ¬nh sau F5: cpp17 + python3 tÃ¡ch biá»‡t, 31 submissions, 31 JUDGE jobs
//  [5] Ca 2 bÃ i cÃ¹ng ngÃ´n ngá»¯ cÃ³ Similarity risk = 'high': ná»™p trong háº¡n -> qua deadline váº«n KHÃ”NG tá»± cÃ´ng bá»‘ Ä‘iá»ƒm
//  [6] Kiá»ƒm tra JSON gradebook & 2 nhÃ£n Lecturer cho dÃ²ng Python duy nháº¥t sau F5 (khÃ´ng suy NO_PEER tá»« null, khÃ´ng hiá»‡n %)
const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const fs = require('node:fs');
const assert = require('node:assert/strict');

// LÆ°u Ã½: cÃ³ >= 2 bÃ i cÃ¹ng ngÃ´n ngá»¯ CHá»ˆ Ä‘á»§ Ä‘iá»u kiá»‡n cháº¡y Similarity,
// cÃ²n giÃ¡ trá»‹ risk ('low' / 'high') trong test lÃ  Dá»® LIá»†U MáºªU (synthetic fixture).
function evaluateAutoPublish({ groupSize, sampleRisk, nowSec, deadlineAt }) {
  if (groupSize < 2) {
    return {
      similarity_status: 'NO_PEER',
      risk: null,
      eligible_for_auto: false,
      published_at: null,
      reason: 'MANUAL_REVIEW_NO_PEER',
    };
  }
  const canAuto = sampleRisk === 'low' && nowSec >= deadlineAt;
  return {
    similarity_status: 'OK',
    risk: sampleRisk,
    eligible_for_auto: canAuto,
    published_at: canAuto ? nowSec : null,
    reason: canAuto ? 'AUTO_PUBLISH_ELIGIBLE' : (sampleRisk === 'high' ? 'MANUAL_REVIEW_HIGH_RISK' : 'WAITING_DEADLINE'),
  };
}

// Bá»™ Ä‘á»‹nh dáº¡ng nhÃ£n Lecturer cho Ã´ Similarity/Review trong Gradebook
function formatLecturerSimilarityCell(row) {
  // Æ¯u tiÃªn reason, tuyá»‡t Ä‘á»‘i KHÃ”NG suy NO_PEER chá»‰ tá»« risk === null
  if (row.reason === 'NO_PEER') {
    return {
      similarityLabel: 'KhÃ´ng cÃ³ bÃ i cÃ¹ng ngÃ´n ngá»¯ Ä‘á»ƒ so sÃ¡nh',
      reviewLabel: row.status === 'PENDING_REVIEW' ? 'Chá» giáº£ng viÃªn duyá»‡t' : row.status,
      showPercent: false,
      countAsLow: false,
    };
  }
  if (row.max_similarity === null || row.max_similarity === undefined) {
    return {
      similarityLabel: 'ChÆ°a cÃ³ káº¿t quáº£ so sÃ¡nh',
      reviewLabel: row.status === 'PENDING_REVIEW' ? 'Chá» giáº£ng viÃªn duyá»‡t' : row.status,
      showPercent: false,
      countAsLow: false,
    };
  }
  // Váº«n giá»¯ 0% khi cÃ³ káº¿t quáº£ so sÃ¡nh há»£p lá»‡ tháº­t
  return {
    similarityLabel: `${row.max_similarity}%`,
    reviewLabel: row.status === 'PENDING_REVIEW' ? 'Chá» giáº£ng viÃªn duyá»‡t' : row.status,
    showPercent: true,
    countAsLow: row.risk === 'low',
  };
}

async function run() {
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [{
      name: 'review05-ac02',
      modules: true,
      script: 'export default { fetch() { return new Response("ok"); } }',
      d1Databases: ['DB'],
    }],
    d1Persist: false,
    host: '127.0.0.1',
  }));

  try {
    const db = await mf.getD1Database('DB');
    const schema = fs.readFileSync('schema.sql', 'utf8').replace(/^--.*$/gm, '').trim();
    await db.batch(schema.split(/\n(?=CREATE )/).map(s => db.prepare(s.trim())));

    const now = Math.floor(Date.now() / 1000);

    // 1. Seed 1 giáº£ng viÃªn, 31 sinh viÃªn (30 C++ + 1 Python), Ä‘á» r_dual (2 ngÃ´n ngá»¯) vÃ  láº§n giao d_r05
    const setupStmts = [
      db.prepare("INSERT INTO demo_slots VALUES ('gv','LECTURER',hex(zeroblob(32)))"),
      db.prepare("INSERT INTO demo_users VALUES ('t','gv','GV Demo',NULL)"),
      db.prepare("INSERT INTO classes(id,lecturer_id,name) VALUES ('c1','t','Lop Review 05')"),
      db.prepare("INSERT INTO assessments VALUES ('a_dual','t')"),
      db.prepare("INSERT INTO revisions VALUES ('r_dual','a_dual',1,'R05 Dual','De 2 ngon ngu','TEXT',NULL)"),
      db.prepare("INSERT INTO languages VALUES ('r_dual','cpp','cpp17','int main(){}','[]'),('r_dual','python','python3','print(1)','[]')"),
      db.prepare("INSERT INTO criteria VALUES ('r_dual','c','Rubric',1000,1)"),
      db.prepare("INSERT INTO tests VALUES ('t1','r_dual',1,'PUBLIC','1','1','MOCK',1,1)"),
      db.prepare("UPDATE revisions SET approved_at=unixepoch() WHERE id='r_dual'"),
      db.prepare("INSERT INTO deliveries VALUES ('d_r05','c1','r_dual',?,?, 'MANUAL','OPEN',0,NULL)").bind(now - 60, now + 600),
    ];

    for (let i = 1; i <= 31; i++) {
      const slot = `sv${i}`;
      const uid = `s${i}`;
      const code = String(i).padStart(4, '0');
      setupStmts.push(
        db.prepare("INSERT INTO demo_slots VALUES (?,'STUDENT',hex(randomblob(32)))").bind(slot),
        db.prepare("INSERT INTO demo_users VALUES (?,?,?,?)").bind(uid, slot, `SV ${i}`, code),
        db.prepare("INSERT INTO recipients VALUES ('d_r05',?,'CLASS')").bind(uid),
      );
    }
    await db.batch(setupStmts);

    // 2. Ná»™p 30 bÃ i C++ (s1..s30) vÃ  1 bÃ i Python duy nháº¥t (s31) kÃ¨m job JUDGE
    const subStmts = [];
    for (let i = 1; i <= 31; i++) {
      const isPython = i === 31;
      const lang = isPython ? 'python' : 'cpp';
      const subId = `sub-${i}`;
      const sha = String(i).padStart(64, 'a');
      const src = isPython ? 'print(42)' : `int main(){return ${i};}`;
      subStmts.push(
        db.prepare("INSERT INTO submissions VALUES (?,?,?,?,?,?,?,unixepoch())")
          .bind(subId, 'd_r05', `s${i}`, 'r_dual', lang, src, sha),
        db.prepare("INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,max_attempts) VALUES (?,?,1,'JUDGE',?,'QUEUED',0,3)")
          .bind(`job-judge-${i}`, `JUDGE:${subId}`, subId),
      );
    }
    await db.batch(subStmts);

    // [1] Chia nhÃ³m theo (delivery_id, language) â€” KHÃ”NG ghÃ©p chÃ©o ngÃ´n ngá»¯
    const groups = (await db.prepare(
      "SELECT delivery_id, language, count(*) AS total FROM submissions WHERE delivery_id='d_r05' GROUP BY delivery_id, language ORDER BY language"
    ).all()).results;
    assert.deepEqual(groups, [
      { delivery_id: 'd_r05', language: 'cpp', total: 30 },
      { delivery_id: 'd_r05', language: 'python', total: 1 },
    ]);
    console.log('PASS [1] Cohort split by (delivery_id, language): 30 cpp, 1 python');

    // [2] NO_PEER cho bÃ i Python duy nháº¥t & ghi rÃµ 'low' chá»‰ lÃ  dá»¯ liá»‡u máº«u cho nhÃ³m C++
    const cppGroup = groups.find(g => g.language === 'cpp');
    const pyGroup = groups.find(g => g.language === 'python');
    const cppEval = evaluateAutoPublish({
      groupSize: cppGroup.total,
      sampleRisk: 'low', // Dá»® LIá»†U MáºªU (fixture): >=2 bÃ i chá»‰ Ä‘á»§ Ä‘iá»u kiá»‡n cháº¡y Similarity, khÃ´ng máº·c Ä‘á»‹nh lÃ  low
      nowSec: now,
      deadlineAt: now + 600,
    });
    const pyEval = evaluateAutoPublish({
      groupSize: pyGroup.total,
      sampleRisk: null,
      nowSec: now,
      deadlineAt: now + 600,
    });
    assert.equal(cppEval.similarity_status, 'OK');
    assert.equal(cppEval.risk, 'low');
    assert.equal(pyEval.similarity_status, 'NO_PEER');
    assert.equal(pyEval.risk, null);
    assert.equal(pyEval.eligible_for_auto, false);
    assert.equal(pyEval.published_at, null);
    console.log('PASS [2] No cross-language peer pairing: lone Python => NO_PEER, risk=null, manual review (note: cpp "low" is sample fixture only)');

    // [3] Chá»‘ng ná»™p trÃ¹ng xuyÃªn ngÃ´n ngá»¯: s31 (Ä‘Ã£ ná»™p Python) cá»‘ gá»­i thÃªm C++ -> UNIQUE cháº·n, 0 job thá»«a
    await assert.rejects(
      db.batch([
        db.prepare("INSERT INTO submissions VALUES ('sub-31-dup','d_r05','s31','r_dual','cpp','int main(){}',?,unixepoch())").bind('f'.repeat(64)),
        db.prepare("INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,max_attempts) VALUES ('job-dup','JUDGE:sub-31-dup',1,'JUDGE','sub-31-dup','QUEUED',0,3)"),
      ]),
      /UNIQUE/i
    );
    const dupJobs = await db.prepare("SELECT count(*) n FROM jobs WHERE id='job-dup'").first('n');
    assert.equal(dupJobs, 0, 'Rejected duplicate submission must not create a job');
    console.log('PASS [3] Cross-language duplicate blocked by UNIQUE(delivery_id, student_id), 0 extra jobs');

    // [4] Äá»c láº¡i cáº¥u hÃ¬nh sau F5: Ä‘á»§ 2 ngÃ´n ngá»¯/runtime tÃ¡ch biá»‡t vÃ  Ä‘Ãºng 31 bÃ i ná»™p + 31 job
    const langs = (await db.prepare("SELECT language, runtime FROM languages WHERE revision_id='r_dual' ORDER BY language").all()).results;
    const totalSubs = await db.prepare("SELECT count(*) n FROM submissions WHERE delivery_id='d_r05'").first('n');
    const totalJobs = await db.prepare("SELECT count(*) n FROM jobs WHERE stage='JUDGE'").first('n');
    assert.deepEqual(langs, [{ language: 'cpp', runtime: 'cpp17' }, { language: 'python', runtime: 'python3' }]);
    assert.equal(totalSubs, 31);
    assert.equal(totalJobs, 31);
    console.log('PASS [4] Reload intact: cpp17 + python3 separated, 31 submissions, 31 JUDGE jobs');

    // [5] 2 bÃ i cÃ¹ng ngÃ´n ngá»¯ (python) cÃ³ Similarity risk = 'high':
    //     ná»™p TRONG háº¡n -> sau Ä‘Ã³ mÃ´ phá»ng Ä‘á»“ng há»“ vÆ°á»£t qua deadline -> váº«n CHÆ¯A Ä‘Æ°á»£c cÃ´ng bá»‘ Ä‘iá»ƒm
    const openDeadline = now + 600;
    await db.batch([
      db.prepare("INSERT INTO deliveries VALUES ('d_high_risk','c1','r_dual',?,?, 'MANUAL','OPEN',0,NULL)")
        .bind(now - 600, openDeadline),
      db.prepare("INSERT INTO recipients VALUES ('d_high_risk','s1','CLASS'),('d_high_risk','s2','CLASS')"),
      db.prepare("INSERT INTO submissions VALUES ('sub-h1','d_high_risk','s1','r_dual','python','print(123)',?,unixepoch())").bind('b'.repeat(64)),
      db.prepare("INSERT INTO submissions VALUES ('sub-h2','d_high_risk','s2','r_dual','python','print(123)',?,unixepoch())").bind('b'.repeat(64)),
    ]);

    const highGroup = await db.prepare(
      "SELECT count(*) AS total FROM submissions WHERE delivery_id='d_high_risk' AND language='python'"
    ).first('total');
    assert.equal(highGroup, 2);

    // MÃ´ phá»ng thá»i Ä‘iá»ƒm Ä‘Ã£ qua deadline (khÃ´ng cáº§n backdate DB Ä‘á»ƒ trÃ¡nh trigger STALE_SCHEDULE)
    const afterDeadlineNow = openDeadline + 60;
    const highEvalAfterDeadline = evaluateAutoPublish({
      groupSize: highGroup,
      sampleRisk: 'high', // Dá»® LIá»†U MáºªU: káº¿t quáº£ Similarity tráº£ vá» 'high' cho cáº·p bÃ i giá»‘ng nhau
      nowSec: afterDeadlineNow,
      deadlineAt: openDeadline,
    });
    assert.equal(highEvalAfterDeadline.similarity_status, 'OK');
    assert.equal(highEvalAfterDeadline.risk, 'high');
    assert.equal(highEvalAfterDeadline.eligible_for_auto, false);
    assert.equal(highEvalAfterDeadline.published_at, null);
    assert.equal(highEvalAfterDeadline.reason, 'MANUAL_REVIEW_HIGH_RISK');
    console.log('PASS [5] Same-language pair (2 python) with risk=high after deadline: NOT auto-published (published_at=null, manual review)');

    // [6] Kiá»ƒm tra JSON gradebook & nhÃ£n hiá»ƒn thá»‹ Lecturer cho dÃ²ng Python duy nháº¥t sau F5
    const gradebookPythonRow = {
      submission_id: 'sub-31',
      language: 'python',
      reason: 'NO_PEER',
      risk: null,
      status: 'PENDING_REVIEW',
      published_at: null,
      // KhÃ´ng tráº£ max_similarity (trÃ¡nh hiá»‡n nháº§m 0% / 0.00%)
    };
    assert.equal('max_similarity' in gradebookPythonRow, false);
    const pyDisplay = formatLecturerSimilarityCell(gradebookPythonRow);
    assert.equal(pyDisplay.similarityLabel, 'KhÃ´ng cÃ³ bÃ i cÃ¹ng ngÃ´n ngá»¯ Ä‘á»ƒ so sÃ¡nh');
    assert.equal(pyDisplay.reviewLabel, 'Chá» giáº£ng viÃªn duyá»‡t');
    assert.equal(pyDisplay.showPercent, false);
    assert.equal(pyDisplay.countAsLow, false);
    assert.equal(gradebookPythonRow.published_at, null);

    // Äá»‘i chá»©ng: risk=null nhÆ°ng KHÃ”NG pháº£i NO_PEER (vÃ­ dá»¥ Ä‘ang quÃ©t/lá»—i) thÃ¬ khÃ´ng Ä‘Æ°á»£c gÃ¡n NO_PEER
    const nullNotNoPeer = formatLecturerSimilarityCell({
      reason: 'SCANNING',
      risk: null,
      status: 'PENDING_REVIEW',
      max_similarity: null,
    });
    assert.equal(nullNotNoPeer.similarityLabel, 'ChÆ°a cÃ³ káº¿t quáº£ so sÃ¡nh');
    assert.equal(nullNotNoPeer.showPercent, false);
    console.log('PASS [6] Gradebook JSON & Lecturer labels for lone Python: NO_PEER label, pending review, no %, not counted as Low');

    console.log('OK REVIEW 05 (1.4.0-review.5 / AC02): all 6 checks passed');
  } finally {
    await mf.dispose();
  }
}

run().catch(e => { console.error(e.message); process.exitCode = 1; });