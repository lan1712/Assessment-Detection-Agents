// verify-r09-ac09.cjs — Kiểm chứng toàn diện R09 / AC09 & Review 05 (1.4.0-review.5)
// Dữ liệu: Mock-R09.json + 00-staging.sql -> 04-auto.review.sql (Miniflare D1 in-memory)
// Bao phủ 8 nhóm:
//  [1] Đủ 6 cặp duy nhất từ Mock-R09.json (A,B,C,D Python) & CHECK(left_id < right_id)
//  [2] Nạp lặp (idempotency) & đảo chiều cặp (C–A -> A–C) vẫn đúng 6 cặp, 0 trùng lặp
//  [3] Mô phỏng max_similarity và thứ tự giảm dần sau khi đọc lại từ D1 cho A, B, C, D
//  [4] Thiếu cặp (PARTIAL): không điền 0%, đọc lại trạng thái PARTIAL, KHÔNG tự công bố
//  [5] Tách ngôn ngữ & nhóm 1 bài (NO_PEER): trigger tự gán UNAVAILABLE/NO_PEER, risk=null, không Viva, duyệt tay
//  [6] Chính sách Auto Publish: AVAILABLE+low tự công bố qua hạn; medium duyệt tay; high bắt buộc 2–3 câu Viva + viva_confirmed=1
//  [7] PROVIDER_ERROR: ràng buộc trạng thái QUEUED/BLOCKED theo số lượt
//  [8] Phân quyền xem mã nguồn: LECTURER xem 2 nguồn + vùng khớp; STUDENT bị chặn 403 / không lộ mã người khác

const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const fs = require('node:fs');
const path = require('node:path');
const reviewDir = path.resolve(__dirname, '../v1.4/review05');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// Chuẩn hóa thứ tự cặp (left_id < right_id) và đổi cả vùng dòng khi đảo chiều
function normalizePair(p) {
  if (p.left_id === p.right_id) {
    throw new Error('SELF_PAIR_NOT_ALLOWED');
  }
  if (p.left_id < p.right_id) {
    return {
      left_id: p.left_id,
      right_id: p.right_id,
      percent_bp: Math.round(p.percent * 100),
      left_lines: p.left_lines || [],
      right_lines: p.right_lines || [],
    };
  }
  return {
    left_id: p.right_id,
    right_id: p.left_id,
    percent_bp: Math.round(p.percent * 100),
    left_lines: p.right_lines || [],
    right_lines: p.left_lines || [],
  };
}

// Đọc danh sách đối tác theo thứ tự giảm dần (cùng tỷ lệ xếp theo ID)
function formatSimilarityForSubmission(submissionId, rows) {
  const list = rows
    .filter((r) => r.left_id === submissionId || r.right_id === submissionId)
    .map((r) => {
      const isLeft = r.left_id === submissionId;
      return {
        peer_id: isLeft ? r.right_id : r.left_id,
        percent: r.percent_bp / 100,
        percent_bp: r.percent_bp,
        my_lines: JSON.parse(isLeft ? r.left_lines : r.right_lines),
        peer_lines: JSON.parse(isLeft ? r.right_lines : r.left_lines),
      };
    })
    .sort((a, b) => (b.percent_bp - a.percent_bp) || a.peer_id.localeCompare(b.peer_id));

  return {
    max_similarity: list.length > 0 ? list[0].percent : null,
    top_peer_id: list.length > 0 ? list[0].peer_id : null,
    pairs: list,
  };
}

// Mô phỏng API đọc cặp đối chiếu có kiểm tra quyền (CHỈ LECTURER chủ lớp)
async function getPairComparison(db, actor, batchId, language, id1, id2) {
  if (!actor || actor.role !== 'LECTURER') {
    return { status: 403, body: { code: 'FORBIDDEN', message: 'Student cannot view other submissions' } };
  }
  const [leftId, rightId] = id1 < id2 ? [id1, id2] : [id2, id1];
  const row = await db.prepare(
    `SELECT p.*, b.delivery_id, c.lecturer_id,
            s1.source_code AS left_code, s2.source_code AS right_code
     FROM pairs p
     JOIN batches b ON b.id = p.batch_id
     JOIN deliveries d ON d.id = b.delivery_id
     JOIN classes c ON c.id = d.class_id
     JOIN submissions s1 ON s1.id = p.left_id
     JOIN submissions s2 ON s2.id = p.right_id
     WHERE p.batch_id = ? AND p.language = ? AND p.left_id = ? AND p.right_id = ?`
  ).bind(batchId, language, leftId, rightId).first();

  if (!row) return { status: 404, body: { code: 'NOT_FOUND' } };
  if (row.lecturer_id !== actor.id) return { status: 403, body: { code: 'FORBIDDEN' } };
  return {
    status: 200,
    body: {
      left_id: row.left_id,
      right_id: row.right_id,
      percent: row.percent_bp / 100,
      left_lines: JSON.parse(row.left_lines),
      right_lines: JSON.parse(row.right_lines),
      left_code: row.left_code,
      right_code: row.right_code,
    },
  };
}

async function run() {
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [{
      name: 'verify-r09-ac09',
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
    const runSplit = async (sql) => {
      const stmts = sql.split(/;\s*(?:\r?\n|$)/).map(s => s.trim()).filter(Boolean);
      await db.batch(stmts.map(s => db.prepare(s)));
    };

    await runSplit(loadSql('00-staging.sql'));
    await runSplit(loadSql('01-domain.review.sql'));
    const guards = loadSql('02-guards.review.sql')
      .split(/\r?\n(?=CREATE\s+TRIGGER\b)/i).map(s => s.trim()).filter(Boolean);
    await db.batch(guards.map(s => db.prepare(s)));

    const closeSql = loadSql('03-close.review.sql');
    const autoSql = loadSql('04-auto.review.sql');
    const mock = JSON.parse(fs.readFileSync(path.join(reviewDir, 'Mock-R09.json'), 'utf8'));
    const { A, B, C, D } = mock.ids;
    const CPP_SOLO = '00000000-0000-4000-8000-0000000000c1';
    const now = Math.floor(Date.now() / 1000);

    // Seed GV, 5 SV (4 Python A/B/C/D + 1 C++ solo), đề 2 ngôn ngữ (python3 + cpp17)
    await db.batch([
      db.prepare("INSERT INTO demo_slots VALUES ('gv','LECTURER',hex(zeroblob(32))),('gv_other','LECTURER',?)").bind(sha256('gv2')),
      db.prepare("INSERT INTO demo_users VALUES ('t1','gv','GV Demo',NULL),('t2','gv_other','GV Khac',NULL)"),
      db.prepare("INSERT INTO demo_slots VALUES ('svA','STUDENT',?),('svB','STUDENT',?),('svC','STUDENT',?),('svD','STUDENT',?),('svE','STUDENT',?)")
        .bind(sha256('kA'), sha256('kB'), sha256('kC'), sha256('kD'), sha256('kE')),
      db.prepare("INSERT INTO demo_users VALUES ('uA','svA','SV A','0001'),('uB','svB','SV B','0002'),('uC','svC','SV C','0003'),('uD','svD','SV D','0004'),('uE','svE','SV E','0005')"),
      db.prepare("INSERT INTO classes(id,lecturer_id,name) VALUES ('c1','t1','Lop R09')"),
      db.prepare("INSERT INTO assessments VALUES ('a1','t1')"),
      db.prepare("INSERT INTO revisions VALUES ('r1','a1',1,'De R09','Mo ta','TEXT',NULL)"),
      db.prepare("INSERT INTO languages VALUES ('r1','cpp','cpp17','int main(){}','[]'),('r1','python','python3','print(1)','[]')"),
      db.prepare("INSERT INTO criteria VALUES ('r1','c','Rubric',1000,1)"),
      db.prepare("INSERT INTO tests VALUES ('t1','r1',1,'PUBLIC','1','1','MOCK',1,1)"),
      db.prepare("UPDATE revisions SET approved_at=unixepoch() WHERE id='r1'"),
      db.prepare("INSERT INTO deliveries VALUES ('d_r09','c1','r1',?,?, 'AUTO','OPEN',0,NULL)").bind(now - 600, now + 600),
      db.prepare("INSERT INTO recipients VALUES ('d_r09','uA','CLASS'),('d_r09','uB','CLASS'),('d_r09','uC','CLASS'),('d_r09','uD','CLASS'),('d_r09','uE','CLASS')"),
      db.prepare("INSERT INTO submissions VALUES (?,'d_r09','uA','r1','python','print(\"A\")',?,unixepoch())").bind(A, sha256('A')),
      db.prepare("INSERT INTO submissions VALUES (?,'d_r09','uB','r1','python','print(\"B\")',?,unixepoch())").bind(B, sha256('B')),
      db.prepare("INSERT INTO submissions VALUES (?,'d_r09','uC','r1','python','print(\"C\")',?,unixepoch())").bind(C, sha256('C')),
      db.prepare("INSERT INTO submissions VALUES (?,'d_r09','uD','r1','python','print(\"D\")',?,unixepoch())").bind(D, sha256('D')),
      db.prepare("INSERT INTO submissions VALUES (?,'d_r09','uE','r1','cpp','int main(){return 0;}',?,unixepoch())").bind(CPP_SOLO, sha256('E')),
    ]);

    // Represent the deadline elapsing after valid submissions are seeded.
    await db.prepare("UPDATE deliveries SET deadline_at=unixepoch()-1, revision=revision+1 WHERE id='d_r09'").run();
    const rev = await db.prepare("SELECT revision FROM deliveries WHERE id='d_r09'").first('revision');
    const closeRes = await db.prepare(closeSql)
      .bind('batch_r09', 'd_r09', rev, sha256('snap-r09'), 'AUTO', null)
      .all();
    assert.equal(closeRes.results.length, 1);

    // [1] Nạp 6 cặp duy nhất từ Mock-R09.json & kiểm tra CHECK(left_id < right_id)
    await assert.rejects(
      db.prepare("INSERT INTO pairs VALUES ('batch_r09','python',?,?,7000,'[]','[]')").bind(C, A).run(),
      /CHECK/i
    );
    const insertPairSql = `
      INSERT INTO pairs(batch_id,language,left_id,right_id,percent_bp,left_lines,right_lines)
      VALUES ('batch_r09','python',?,?,?,?,?)
      ON CONFLICT(batch_id,language,left_id,right_id) DO NOTHING
    `;
    const pairInserts = (pairs) => pairs.map((p) => {
      const n = normalizePair(p);
      return db.prepare(insertPairSql).bind(
        n.left_id, n.right_id, n.percent_bp,
        JSON.stringify(n.left_lines), JSON.stringify(n.right_lines)
      );
    });
    await db.batch(pairInserts(mock.unique_pairs));
    const count1 = await db.prepare("SELECT count(*) n FROM pairs WHERE batch_id='batch_r09' AND language='python'").first('n');
    assert.equal(count1, 6);
    console.log('PASS [1] Loaded 6 unique pairs from Mock-R09.json & DB CHECK blocked reversed (C,A)');

    // [2] Nạp lặp & đảo chiều cặp (C–A -> A–C) -> vẫn đúng 6 cặp, 0 trùng lặp
    const reversed = {
      left_id: C, right_id: A, percent: 70,
      left_lines: [{ from_line: 8, to_line: 9 }],
      right_lines: [{ from_line: 3, to_line: 4 }],
    };
    const normRev = normalizePair(reversed);
    assert.equal(normRev.left_id, A);
    assert.equal(normRev.right_id, C);
    assert.deepEqual(normRev.left_lines, reversed.right_lines);
    assert.deepEqual(normRev.right_lines, reversed.left_lines);
    await db.prepare(insertPairSql).bind(
      normRev.left_id, normRev.right_id, normRev.percent_bp,
      JSON.stringify(normRev.left_lines), JSON.stringify(normRev.right_lines)
    ).run();
    const count2 = await db.prepare("SELECT count(*) n FROM pairs WHERE batch_id='batch_r09' AND language='python'").first('n');
    assert.equal(count2, 6);
    console.log('PASS [2] Idempotent reload & reversed pair normalization kept exact count=6');

    // [3] Gradebook max_similarity & thứ tự giảm dần Similarity & Viva cho A, B, C, D (sau F5)
    const readPairs = async () => (await db.prepare(
      "SELECT left_id, right_id, percent_bp, left_lines, right_lines FROM pairs WHERE batch_id='batch_r09' AND language='python'"
    ).all()).results;
    const allRows = await readPairs();
    const vA = formatSimilarityForSubmission(A, allRows);
    const vB = formatSimilarityForSubmission(B, allRows);
    const vC = formatSimilarityForSubmission(C, allRows);
    const vD = formatSimilarityForSubmission(D, allRows);
    assert.deepEqual(vA.pairs.map(x => [x.peer_id, x.percent]), [[C, 70], [B, 68], [D, 30]]);
    assert.deepEqual(vB.pairs.map(x => [x.peer_id, x.percent]), [[A, 68], [D, 61], [C, 45]]);
    assert.deepEqual(vC.pairs.map(x => [x.peer_id, x.percent]), [[A, 70], [D, 55], [B, 45]]);
    assert.deepEqual(vD.pairs.map(x => [x.peer_id, x.percent]), [[B, 61], [C, 55], [A, 30]]);
    assert.equal(vA.max_similarity, 70);
    assert.equal(vB.max_similarity, 68);
    assert.equal(vC.max_similarity, 70);
    assert.equal(vD.max_similarity, 61);
    console.log('PASS [3] Ordering & max_similarity match 08-Similarity.md table for A, B, C, D');

    // [4] Thiếu cặp (PARTIAL): không điền 0%, giữ trạng thái PARTIAL, KHÔNG tự công bố
    const partial = mock.partial_example_A;
    await db.batch([
      db.prepare("UPDATE scans SET availability='PARTIAL', reason=NULL WHERE batch_id='batch_r09' AND language='python'"),
      db.prepare("DELETE FROM pairs WHERE batch_id='batch_r09' AND language='python'"),
      ...pairInserts(partial.pairs),
    ]);
    const scanPy = await db.prepare("SELECT availability, reason FROM scans WHERE batch_id='batch_r09' AND language='python'").first();
    assert.deepEqual(scanPy, { availability: partial.availability, reason: null });
    const partialRows = await readPairs();
    assert.equal(partialRows.length, 1);
    const partialA = formatSimilarityForSubmission(A, partialRows);
    assert.deepEqual(partialA.pairs.map(x => [x.peer_id, x.percent, x.my_lines, x.peer_lines]), [
      [C, 70, partial.pairs[0].left_lines, partial.pairs[0].right_lines],
    ]);
    assert.equal(partialA.max_similarity, 70);
    assert.equal(formatSimilarityForSubmission(B, partialRows).max_similarity, null);

    // Seed evaluations & 3 job SUCCEEDED cho đủ 5 bài
    const h = sha256('ok-evidence');
    const evalBatch = [];
    for (const [sid, risk] of [[A, 'low'], [B, 'medium'], [C, 'high'], [D, 'low'], [CPP_SOLO, null]]) {
      evalBatch.push(
        db.prepare("INSERT INTO evaluations VALUES (?,0,900,?,'Feedback','[]',?,1,0)").bind(sid, risk, h),
        db.prepare("INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,attempts,max_attempts,result_hash) VALUES (?,?,1,'JUDGE',?,'SUCCEEDED',0,1,3,?)").bind(`jj_${sid}`, `JUDGE:${sid}`, sid, h),
        db.prepare("INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,attempts,max_attempts,result_hash) VALUES (?,?,1,'STATIC',?,'SUCCEEDED',0,1,3,?)").bind(`js_${sid}`, `STATIC:${sid}`, sid, h),
        db.prepare("INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,attempts,max_attempts,result_hash) VALUES (?,?,1,'ASSESS',?,'SUCCEEDED',0,1,3,?)").bind(`ja_${sid}`, `ASSESS:${sid}`, sid, h),
      );
    }
    await db.batch(evalBatch);

    // Khi PARTIAL: 04-auto.review.sql phải công bố 0 bài
    const autoPartial = await db.prepare(autoSql).run();
    assert.equal(autoPartial.meta.changes, 0);
    console.log('PASS [4] PARTIAL one-pair fixture blocks Auto Publish (changes=0)');

    // [5] Nhóm 1 bài C++ (NO_PEER) tự động được trigger gán UNAVAILABLE/NO_PEER, risk=null, duyệt tay không cần Viva
    const scanCpp = await db.prepare("SELECT availability, reason FROM scans WHERE batch_id='batch_r09' AND language='cpp'").first();
    assert.deepEqual(scanCpp, { availability: mock.singleton_example.availability, reason: mock.singleton_example.reason });
    const loneCpp = formatSimilarityForSubmission(CPP_SOLO, await readPairs());
    assert.deepEqual(loneCpp.pairs, mock.singleton_example.pairs);
    assert.equal(loneCpp.max_similarity, null);
    assert.equal(await db.prepare('SELECT risk FROM evaluations WHERE submission_id=?').bind(CPP_SOLO).first('risk'), null);
    await db.prepare(
      "INSERT INTO decisions(submission_id,actor_id,revision,decision,final_cents,teacher_feedback,private_reason,viva_confirmed,published_at) VALUES (?,'t1',0,'KEEP',900,'Manual OK',NULL,0,unixepoch())"
    ).bind(CPP_SOLO).run();
    console.log('PASS [5] Lone C++ submission => UNAVAILABLE/NO_PEER, risk=null, manual KEEP allowed without Viva');

    // [6] Chính sách Auto Publish & Viva khi python chuyển sang AVAILABLE
    await db.batch([
      db.prepare("DELETE FROM pairs WHERE batch_id='batch_r09' AND language='python'"),
      ...pairInserts(mock.unique_pairs),
      db.prepare("UPDATE scans SET availability='AVAILABLE', reason=NULL WHERE batch_id='batch_r09' AND language='python'"),
    ]);
    assert.equal((await readPairs()).length, 6);
    const autoAvail = await db.prepare(autoSql).run();
    assert.equal(autoAvail.meta.changes, 2, 'Only A (low) and D (low) must be auto-published');
    // C (high) chưa có Viva -> bị trigger REVIEW_BLOCKED chặn
    await assert.rejects(
      db.prepare("INSERT INTO decisions VALUES (?,'t1',0,'KEEP',900,'Try',NULL,0,unixepoch())").bind(C).run(),
      /REVIEW_BLOCKED/i
    );
    // Thêm 2 câu Viva và xác nhận viva_confirmed=1 -> cho phép duyệt tay
    const evidence = JSON.stringify([{ from_line: 1, to_line: 1 }]);
    await db.prepare("INSERT INTO viva VALUES (?,1,'What runs first?','The print call',?),(?,2,'What is printed?','C',?)")
      .bind(C, evidence, C, evidence).run();
    const vivaRows = await db.prepare('SELECT evidence_lines FROM viva WHERE submission_id=? ORDER BY ordinal').bind(C).all();
    assert.deepEqual(vivaRows.results.map(row => JSON.parse(row.evidence_lines)), [JSON.parse(evidence), JSON.parse(evidence)]);
    await assert.rejects(
      db.prepare("INSERT INTO decisions VALUES (?,'t1',0,'KEEP',900,'Unconfirmed',NULL,0,unixepoch())").bind(C).run(),
      /REVIEW_BLOCKED/i
    );
    await db.prepare("INSERT INTO decisions VALUES (?,'t1',0,'KEEP',900,'Viva OK',NULL,1,unixepoch())").bind(C).run();
    // B (medium) duyệt tay bình thường
    await db.prepare("INSERT INTO decisions VALUES (?,'t1',0,'KEEP',900,'Medium OK',NULL,0,unixepoch())").bind(B).run();
    console.log('PASS [6] AVAILABLE: A+D(low) auto-published (2), B(medium) manual, C(high) required 2 Viva + confirmation');

    // [7] PROVIDER_ERROR: cho phép QUEUED retry khi attempts < max_attempts, chặn khi hết lượt (attempts = max_attempts)
    await db.prepare(
      "INSERT INTO jobs(id,job_key,generation,stage,batch_id,language,state,available_at,attempts,max_attempts,error_code) VALUES ('j_sim_retry','SIM:batch_r09:python',1,'SIMILARITY','batch_r09','python','QUEUED',0,1,3,'SIMILARITY_PROVIDER_ERROR')"
    ).run();
    await assert.rejects(
      db.prepare(
        "INSERT INTO jobs(id,job_key,generation,stage,batch_id,language,state,available_at,attempts,max_attempts,error_code) VALUES ('j_sim_bad','SIM:batch_r09:python',2,'SIMILARITY','batch_r09','python','QUEUED',0,3,3,'SIMILARITY_PROVIDER_ERROR')"
      ).run(),
      /CHECK/i
    );
    await db.prepare(
      "INSERT INTO jobs(id,job_key,generation,stage,batch_id,language,state,available_at,attempts,max_attempts,error_code) VALUES ('j_sim_blk','SIM:batch_r09:python',2,'SIMILARITY','batch_r09','python','BLOCKED',0,3,3,'SIMILARITY_PROVIDER_ERROR')"
    ).run();
    console.log('PASS [7] SIMILARITY_PROVIDER_ERROR queue constraints enforce attempt limit');

    // [8] Phân quyền xem mã nguồn: LECTURER chủ lớp 200; LECTURER khác & STUDENT 403
    const okLec = await getPairComparison(db, { id: 't1', role: 'LECTURER' }, 'batch_r09', 'python', C, A);
    const badLec = await getPairComparison(db, { id: 't2', role: 'LECTURER' }, 'batch_r09', 'python', A, C);
    const badStu = await getPairComparison(db, { id: 'uA', role: 'STUDENT' }, 'batch_r09', 'python', A, C);
    assert.equal(okLec.status, 200);
    assert.equal(okLec.body.left_id, A);
    assert.equal(okLec.body.right_id, C);
    assert.equal(okLec.body.percent, 70);
    assert.equal(badLec.status, 403);
    assert.equal(badStu.status, 403);
    assert.equal('right_code' in badStu.body, false);
    console.log('PASS [8] Mock read access: owner lecturer 200, other lecturer 403, student 403');

    console.log('OK R09 / AC09 REVIEW 05: all 8 checks passed');
  } finally {
    await mf.dispose();
  }
}

run().catch((e) => {
  console.error('R09/AC09 FAIL:', e.message);
  process.exitCode = 1;
});