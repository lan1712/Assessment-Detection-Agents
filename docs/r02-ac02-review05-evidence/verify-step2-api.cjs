// verify-step2-api.cjs — Kiểm thử chuyên sâu Bước 2 (API + D1 local cho R02 / AC02)
const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const fs = require('node:fs');
const path = require('node:path');
const reviewDir = path.resolve(__dirname, '../v1.4/review05');
const assert = require('node:assert/strict');

const MAX_BYTES = 256 * 1024;

// Worker mô phỏng chính xác checklist Bước 2 trước khi ghi D1 batch
const workerScript = `
const MAX_BYTES = ${MAX_BYTES};
const EXT_TO_LANG = { '.cpp': 'cpp', '.py': 'python' };

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function normalizeNewline(s) {
  return s.replace(/\\r\\n/g, '\\n');
}

function validateFile(filename, bytes, declaredLang) {
  if (!filename || typeof filename !== 'string') {
    return { ok: false, code: 'INVALID_FILE_TYPE', reason: 'missing_filename' };
  }
  const lower = filename.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot < 0) {
    return { ok: false, code: 'INVALID_FILE_TYPE', reason: 'no_extension' };
  }
  const ext = lower.slice(dot);
  const extLang = EXT_TO_LANG[ext];
  if (!extLang || extLang !== declaredLang) {
    return { ok: false, code: 'INVALID_FILE_TYPE', reason: 'ext_mismatch:' + ext + '!=' + declaredLang };
  }
  if (!bytes || bytes.length === 0 || bytes.length > MAX_BYTES) {
    return { ok: false, code: 'INVALID_FILE_TYPE', reason: 'bad_size:' + (bytes ? bytes.length : 0) };
  }
  // Chặn byte null (nhị phân) và UTF-8 lỗi
  if (bytes.includes(0)) {
    return { ok: false, code: 'INVALID_FILE_TYPE', reason: 'null_byte' };
  }
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, code: 'INVALID_FILE_TYPE', reason: 'invalid_utf8' };
  }
  if (text.trim().length === 0) {
    return { ok: false, code: 'INVALID_FILE_TYPE', reason: 'empty_text' };
  }
  return { ok: true, text: normalizeNewline(text) };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const submitMatch = url.pathname.match(/^\\/api\\/v2\\/deliveries\\/([^/]+)\\/submissions$/);
    const getMatch = url.pathname.match(/^\\/api\\/v2\\/deliveries\\/([^/]+)\\/my-submission$/);

    // Xác thực đơn giản mô phỏng session #116
    const auth = request.headers.get('authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token) return json(401, { code: 'UNAUTHORIZED' });

    const user = await env.DB.prepare(
      'SELECT u.id, s.role FROM demo_users u JOIN demo_slots s ON s.username = u.username WHERE u.id = ?'
    ).bind(token).first();
    if (!user) return json(401, { code: 'UNAUTHORIZED' });

// GET: đọc lại biên nhận sau F5 (Receipt v2 — không trả source_sha256 cho UI)
    if (getMatch && request.method === 'GET') {
      const deliveryId = getMatch[1];
      const row = await env.DB.prepare(
        \`SELECT s.*, l.runtime
         FROM submissions s
         JOIN languages l ON l.revision_id = s.revision_id AND l.language = s.language
         WHERE s.delivery_id = ? AND s.student_id = ?\`
      ).bind(deliveryId, user.id).first();
      if (!row) return json(404, { code: 'NOT_FOUND' });
      return json(200, {
        submission_id: row.id,
        delivery_id: row.delivery_id,
        revision_id: row.revision_id,
        language: row.language,
        runtime: row.runtime,
        accepted_at: row.accepted_at,
        can_submit_again: false,
      });
    }

    if (!submitMatch || request.method !== 'POST') return json(404, { code: 'NOT_FOUND' });
    const deliveryId = submitMatch[1];

    // 1. Auth role & scope lớp học (#116)
    if (user.role !== 'STUDENT') return json(403, { code: 'FORBIDDEN' });
    const recipient = await env.DB.prepare(
      'SELECT 1 ok FROM recipients WHERE delivery_id = ? AND student_id = ?'
    ).bind(deliveryId, user.id).first();
    if (!recipient) return json(403, { code: 'FORBIDDEN' });

    // 2. Cửa sổ nộp & luôn lấy revision_id từ deliveries (bỏ qua nếu client gửi kèm)
    const delivery = await env.DB.prepare(
      'SELECT id, revision_id, status, opens_at, deadline_at FROM deliveries WHERE id = ?'
    ).bind(deliveryId).first();
    if (!delivery) return json(404, { code: 'NOT_FOUND' });

    const now = Math.floor(Date.now() / 1000);
    if (delivery.status !== 'OPEN' || now < delivery.opens_at || now >= delivery.deadline_at) {
      return json(409, { code: 'DELIVERY_CLOSED' });
    }

    // 3. Parse multipart & kiểm tra ngôn ngữ được phép theo revision_id của server
    const form = await request.formData();
    const declaredLang = String(form.get('language') || '').trim().toLowerCase();
    const langCfg = await env.DB.prepare(
      'SELECT runtime, template, editable_lines FROM languages WHERE revision_id = ? AND language = ?'
    ).bind(delivery.revision_id, declaredLang).first();
    if (!langCfg) return json(400, { code: 'LANGUAGE_NOT_ALLOWED' });

    // 4. Kiểm tra số file & định dạng (giữ nguyên tên file gốc dù workerd parse thành string)
    const files = form.getAll('file');
    if (files.length !== 1) {
      return json(400, { code: 'INVALID_FILE_TYPE', reason: 'file_count:' + files.length });
    }
    const file = files[0];
    const isFileObj = file && typeof file !== 'string' && typeof file.arrayBuffer === 'function';
    const fileName = isFileObj ? file.name : String(form.get('filename') || '');
    const bytes = isFileObj
      ? new Uint8Array(await file.arrayBuffer())
      : new TextEncoder().encode(String(file || ''));
    const check = validateFile(fileName, bytes, declaredLang);
    if (!check.ok) {
      return json(400, { code: check.code, reason: check.reason });
    }

    // 5. Ghi nguyên tử submissions + jobs trong 1 D1 batch
    const subId = 'sub-' + crypto.randomUUID();
    const jobId = 'job-' + crypto.randomUUID();
    const sha = await sha256Hex(check.text);
    const acceptedAt = Math.floor(Date.now() / 1000);

    try {
      await env.DB.batch([
        env.DB.prepare(
          'INSERT INTO submissions VALUES (?,?,?,?,?,?,?,?)'
        ).bind(subId, deliveryId, user.id, delivery.revision_id, declaredLang, check.text, sha, acceptedAt),
        env.DB.prepare(
          \`INSERT INTO jobs(id, job_key, generation, stage, submission_id, state, available_at, max_attempts)
           VALUES (?, ?, 1, 'JUDGE', ?, 'QUEUED', 0, 3)\`
        ).bind(jobId, 'JUDGE:' + subId, subId),
      ]);
      // Receipt v2: trả submission_id, language, runtime, accepted_at (không trả hash cho UI)
      return json(201, {
        submission_id: subId,
        delivery_id: deliveryId,
        language: declaredLang,
        runtime: langCfg.runtime,
        accepted_at: acceptedAt,
      });
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      if (/UNIQUE/i.test(msg)) return json(409, { code: 'DUPLICATE_SUBMISSION' });
      if (/submit_guard|CLOSED|deadline/i.test(msg)) return json(409, { code: 'DELIVERY_CLOSED' });
      if (/FOREIGN KEY/i.test(msg)) return json(400, { code: 'LANGUAGE_NOT_ALLOWED' });
      return json(500, { code: 'INTERNAL_ERROR' });
    }
  }
};
`;

function makeForm(fields, files) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  for (const f of files) {
    fd.append('filename', f.name);
    fd.append('file', new Blob([f.content], { type: f.type || 'application/octet-stream' }), f.name);
  }
  return fd;
}

async function run() {
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [{ name: 'step2-api', modules: true, script: workerScript, d1Databases: ['DB'] }],
    d1Persist: false,
    host: '127.0.0.1',
  }));

  try {
    const db = await mf.getD1Database('DB');
    const schema = fs.readFileSync(path.join(reviewDir, 'schema.sql'), 'utf8').replace(/^--.*$/gm, '').trim();
    await db.batch(schema.split(/\n(?=CREATE )/).map(s => db.prepare(s.trim())));

    const now = Math.floor(Date.now() / 1000);
    await db.batch([
      db.prepare("INSERT INTO demo_slots VALUES ('gv','LECTURER',hex(zeroblob(32))),('sv1','STUDENT',hex(randomblob(32))),('sv2','STUDENT',hex(randomblob(32))),('sv_other','STUDENT',hex(randomblob(32)))"),
      db.prepare("INSERT INTO demo_users VALUES ('t','gv','GV Demo',NULL),('s1','sv1','SV 1','0001'),('s2','sv2','SV 2','0002'),('s_out','sv_other','SV Khac','9999')"),
      db.prepare("INSERT INTO classes(id,lecturer_id,name) VALUES ('c1','t','Lop A')"),
      db.prepare("INSERT INTO assessments VALUES ('a_dual','t'),('a_old','t')"),
      db.prepare("INSERT INTO revisions VALUES ('r_dual','a_dual',1,'Dual','De 2 ngon ngu','TEXT',NULL),('r_old','a_old',1,'Old','De cu 1 ngon ngu','TEXT',NULL)"),
      db.prepare("INSERT INTO languages VALUES ('r_dual','cpp','cpp17','int main(){}','[]'),('r_dual','python','python3','print(1)','[]'),('r_old','cpp','cpp17','int main(){}','[]')"),
      db.prepare("INSERT INTO criteria VALUES ('r_dual','c','Rubric',1000,1),('r_old','c','Rubric',1000,1)"),
      db.prepare("INSERT INTO tests VALUES ('t1','r_dual',1,'PUBLIC','1','1','MOCK',1,1),('t2','r_old',1,'PUBLIC','1','1','MOCK',1,1)"),
      db.prepare("UPDATE revisions SET approved_at=unixepoch() WHERE id IN ('r_dual','r_old')"),
      db.prepare("INSERT INTO deliveries VALUES ('d_dual','c1','r_dual',?,?, 'MANUAL','OPEN',0,NULL),('d_old','c1','r_old',?,?, 'MANUAL','OPEN',0,NULL),('d_future','c1','r_dual',?,?, 'MANUAL','OPEN',0,NULL),('d_expired','c1','r_dual',?,?, 'MANUAL','OPEN',0,NULL)")
        .bind(now - 60, now + 600, now - 60, now + 600, now + 300, now + 900, now - 600, now - 1),
      db.prepare("INSERT INTO recipients VALUES ('d_dual','s1','CLASS'),('d_dual','s2','CLASS'),('d_old','s1','CLASS'),('d_future','s1','CLASS'),('d_expired','s1','CLASS')"),
    ]);

    const post = async (deliveryId, token, fd) => {
      const encoded = new Response(fd);
      const headers = {
        'content-type': encoded.headers.get('content-type'),
      };
      if (token) headers.authorization = `Bearer ${token}`;
      return mf.dispatchFetch(`http://127.0.0.1/api/v2/deliveries/${deliveryId}/submissions`, {
        method: 'POST',
        headers,
        body: await encoded.arrayBuffer(),
      });
    };

    // [1] Auth: không token & sai role LECTURER
    assert.equal((await post('d_dual', '', makeForm({ language: 'cpp' }, [{ name: 'main.cpp', content: 'int main(){}' }]))).status, 401);
    assert.equal((await post('d_dual', 't', makeForm({ language: 'cpp' }, [{ name: 'main.cpp', content: 'int main(){}' }]))).status, 403);
    console.log('PASS [1] Auth (401 no token, 403 lecturer role)');

    // [2] Scope: SV lớp khác biết delivery_id
    assert.equal((await post('d_dual', 's_out', makeForm({ language: 'cpp' }, [{ name: 'main.cpp', content: 'int main(){}' }]))).status, 403);
    console.log('PASS [2] Scope (403 outsider student)');

    // [3] Window: chưa mở & đã hết hạn
    assert.equal((await post('d_future', 's1', makeForm({ language: 'cpp' }, [{ name: 'main.cpp', content: 'int main(){}' }]))).status, 409);
    assert.equal((await post('d_expired', 's1', makeForm({ language: 'cpp' }, [{ name: 'main.cpp', content: 'int main(){}' }]))).status, 409);
    console.log('PASS [3] Window (409 future & expired)');

    // [4] File validation: 0 byte, >256KiB, binary, 2 file, lệch đuôi
    const badFiles = [
      [{ language: 'cpp' }, [{ name: 'main.cpp', content: '' }]],
      [{ language: 'cpp' }, [{ name: 'main.cpp', content: 'a'.repeat(MAX_BYTES + 1) }]],
      [{ language: 'cpp' }, [{ name: 'main.cpp', content: new Uint8Array([0, 1, 2]) }]],
      [{ language: 'cpp' }, [{ name: 'a.cpp', content: '1' }, { name: 'b.cpp', content: '2' }]],
      [{ language: 'python' }, [{ name: 'main.py.cpp', content: 'print(1)' }]],
    ];
    for (let i = 0; i < badFiles.length; i++) {
      const [fields, files] = badFiles[i];
      const res = await post('d_dual', 's1', makeForm(fields, files));
      if (res.status !== 400) {
        console.error(`BAD_FILE #${i} status=${res.status}`, await res.text());
      }
      assert.equal(res.status, 400);
    }
    console.log('PASS [4] File validation (empty, >256KiB, binary, multi-file, ext mismatch)');

    // [5] Config: đề cũ 1 ngôn ngữ (cpp) nhưng gửi python
    const oldRes = await post('d_old', 's1', makeForm({ language: 'python' }, [{ name: 'main.py', content: 'print(1)' }]));
    assert.equal(oldRes.status, 400);
    assert.equal((await oldRes.json()).code, 'LANGUAGE_NOT_ALLOWED');
    console.log('PASS [5] Config (400 LANGUAGE_NOT_ALLOWED on legacy 1-lang revision)');

    // [6] Tamper: giả mạo revision_id của đề 2 ngôn ngữ khi nộp vào đề cũ 1 ngôn ngữ
    const tamperRes = await post('d_old', 's1', makeForm({ language: 'python', revision_id: 'r_dual' }, [{ name: 'main.py', content: 'print(1)' }]));
    assert.equal(tamperRes.status, 400);
    assert.equal((await tamperRes.json()).code, 'LANGUAGE_NOT_ALLOWED');
    console.log('PASS [6] Tamper (ignored client revision_id, enforced delivery.revision_id)');

    // [7] Race: gửi đồng thời .cpp và .py lặp 10 lần trên 10 delivery độc lập
    let winner;
    for (let i = 0; i < 10; i++) {
      const dId = `d_race_${i}`;
      await db.batch([
        db.prepare("INSERT INTO deliveries VALUES (?,'c1','r_dual',?,?, 'MANUAL','OPEN',0,NULL)").bind(dId, now - 60, now + 600),
        db.prepare("INSERT INTO recipients VALUES (?,'s1','CLASS')").bind(dId),
      ]);
      const [r1, r2] = await Promise.all([
        post(dId, 's1', makeForm({ language: 'cpp' }, [{ name: 'main.cpp', content: `int main(){return ${i};}` }])),
        post(dId, 's1', makeForm({ language: 'python' }, [{ name: 'main.py', content: `print(${i})` }])),
      ]);
      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      if (statuses[0] !== 201 || statuses[1] !== 409) {
        console.error('RACE BODY:', await r1.clone().text(), await r2.clone().text());
      }
      assert.deepEqual(statuses, [201, 409], `Race #${i} expected [201, 409], got ${statuses}`);
      const saved = await db.prepare(
        "SELECT s.id, (SELECT count(*) FROM jobs j WHERE j.submission_id=s.id AND j.stage='JUDGE') AS judge_jobs FROM submissions s WHERE s.delivery_id=? AND s.student_id='s1'"
      ).bind(dId).all();
      assert.equal(saved.results.length, 1);
      assert.equal(saved.results[0].judge_jobs, 1);
      if (i === 0) winner = await (r1.status === 201 ? r1 : r2).json();
    }
    const orphanJobs = await db.prepare('SELECT count(*) n FROM jobs WHERE submission_id NOT IN (SELECT id FROM submissions)').first('n');
    assert.equal(orphanJobs, 0, 'No orphan jobs allowed');
    console.log('PASS [7] Race 10x (exactly 1x 201, 1x 409, 1 JUDGE per winner, 0 orphan jobs)');

    // [8] Reload sau F5: khớp Receipt v2 (submission_id, language, accepted_at), khóa form, không trả source_sha256
    const verifyReceiptReload = async (deliveryId, token, expected) => {
      const res = await mf.dispatchFetch(`http://127.0.0.1/api/v2/deliveries/${deliveryId}/my-submission`, {
        headers: { authorization: `Bearer ${token}` },
      });
      assert.equal(res.status, 200);
      const reloaded = await res.json();
      assert.equal(reloaded.submission_id, expected.submission_id);
      assert.equal(reloaded.language, expected.language);
      assert.equal(reloaded.runtime, expected.runtime);
      assert.equal(reloaded.accepted_at, expected.accepted_at);
      assert.equal(reloaded.can_submit_again, false);
      assert.equal('source_sha256' in reloaded, false, 'UI Receipt v2 must not expose source_sha256');
    };

    // 8a. Khớp biên nhận bài thắng ở ca 2 tab đồng thời (d_race_0)
    await verifyReceiptReload('d_race_0', 's1', winner);

    // 8b. Nộp riêng C++ và riêng Python trên 2 delivery độc lập rồi F5
    await db.batch([
      db.prepare("INSERT INTO deliveries VALUES ('d_solo_cpp','c1','r_dual',?,?, 'MANUAL','OPEN',0,NULL)").bind(now - 60, now + 600),
      db.prepare("INSERT INTO deliveries VALUES ('d_solo_py','c1','r_dual',?,?, 'MANUAL','OPEN',0,NULL)").bind(now - 60, now + 600),
      db.prepare("INSERT INTO recipients VALUES ('d_solo_cpp','s1','CLASS'),('d_solo_py','s1','CLASS')"),
    ]);
    const cppWin = await (await post('d_solo_cpp', 's1', makeForm({ language: 'cpp' }, [{ name: 'main.cpp', content: 'int main(){return 0;}' }]))).json();
    const pyWin = await (await post('d_solo_py', 's1', makeForm({ language: 'python' }, [{ name: 'main.py', content: 'print(0)' }]))).json();
    await verifyReceiptReload('d_solo_cpp', 's1', cppWin);
    await verifyReceiptReload('d_solo_py', 's1', pyWin);
    console.log('PASS [8] Reload Receipt v2 (exact submission_id, language, accepted_at; no source_sha256; form locked for race, cpp, py)');

    console.log('OK STEP 2 DEEP CHECK: all 8 groups passed');
  } finally {
    await mf.dispose();
  }
}

run().catch(e => { console.error(e.message); process.exitCode = 1; });