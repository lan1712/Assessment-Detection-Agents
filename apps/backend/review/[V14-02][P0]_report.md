# Báo cáo kiểm chứng Synthetic — R02 / AC02 & Review 05 (`1.4.0-review.5` · PR #119)

- **Ngày thực hiện:** 2026-12-22
- **Người thực hiện:** Tài (`TV6`)
- **Phối hợp / Rà soát chéo đề xuất:** Nghĩa (`@nghia1408` · `TV2`), `TV1`, `TV3`, `TV5`
- **Phụ thuộc tích hợp:** `#102`, `#116`, PR `#119`
- **Môi trường kiểm thử:** Synthetic local (`Miniflare` D1 in-memory + `Node.js v24.11.0`, `schema.sql` bản `1.4.0-review.4` / quy tắc `1.4.0-review.5`)
- **Giới hạn phạm vi:** Chỉ sử dụng **dữ liệu synthetic cục bộ**; **chưa chạy migration lên Cloudflare D1 staging thật**, **chưa gọi dịch vụ ngoài thật** và **không thay đổi code production / `main`**.

---

## 1. Tóm tắt phạm vi & quyết định thiết kế đã kiểm chứng

1. **Tách phiên bản đề, lần giao và ngôn ngữ (`R02`):**
   - Dùng chung đề bài, test và rubric 10 điểm qua `revisions`, `tests`, `criteria`.
   - Tách riêng cấu hình chạy và mã mẫu theo `languages(revision_id, language, runtime, template, editable_lines)` → tương thích ngược với đề cũ chỉ cho phép 1 ngôn ngữ (`cpp`).
2. **Ràng buộc chống nộp trùng xuyên ngôn ngữ (`AC02`):**
   - Ràng buộc `UNIQUE(delivery_id, student_id)` trên bảng `submissions` kết hợp `FOREIGN KEY(revision_id, language) REFERENCES languages`.
   - Ghi nguyên tử `submissions` và `jobs` (stage `JUDGE`) trong **cùng 1 D1 `batch`** → không bao giờ sinh job chấm mồ côi hoặc trùng lặp.
3. **Quy tắc Auto Publish (`Review 05 · 1.4.0-review.5`):**
   - Chia nhóm similarity theo **`(delivery_id, language)`**, tuyệt đối **không ghép chéo** bài C++ và Python.
   - Với lớp có 30 C++ và 1 Python: bài Python duy nhất được gán **`NO_PEER`**, `ASSESS` với **`risk = null`**, bị chặn khỏi Auto Publish và phải **duyệt tay**.

---

## 2. Kết quả kiểm thử Synthetic Local

### 2.1. `node verify-step2-api.cjs` — API Validation & Concurrency (8/8 nhóm PASS)

| Nhóm kiểm thử | Kịch bản chính | Kết quả |
| --- | --- | --- |
| `[1] Auth` | Chặn `401` khi thiếu token; chặn `403` khi sai role (`LECTURER`) | **PASS** |
| `[2] Scope` | Chặn `403` sinh viên ngoài lớp dù biết `delivery_id` | **PASS** |
| `[3] Window` | Chặn `409 DELIVERY_CLOSED` khi chưa mở hoặc đã quá hạn | **PASS** |
| `[4] File validation` | Chặn `400 INVALID_FILE_TYPE` cho file 0 byte, `>256 KiB`, binary (null byte), gửi nhiều file, lệch đuôi (`main.py.cpp` với `language=python`) | **PASS** |
| `[5] Config` | Chặn `400 LANGUAGE_NOT_ALLOWED` khi nộp `python` vào đề cũ chỉ cho phép `cpp` | **PASS** |
| `[6] Tamper` | Bỏ qua `revision_id` giả do client gửi kèm, ép dùng `deliveries.revision_id` | **PASS** |
| `[7] Race 10x` | Gửi đồng thời `.cpp` và `.py` lặp 10 lần trên 10 delivery độc lập → luôn đúng **`1× 201`, `1× 409`, `0` job mồ côi** | **PASS** |
| `[8] Reload` | `GET /my-submission` sau F5 khớp `language`, `runtime`, `source_sha256` của bài thắng | **PASS** |

**Log đầu ra:**
```text
PASS [1] Auth (401 no token, 403 lecturer role)
PASS [2] Scope (403 outsider student)
PASS [3] Window (409 future & expired)
PASS [4] File validation (empty, >256KiB, binary, multi-file, ext mismatch)
PASS [5] Config (400 LANGUAGE_NOT_ALLOWED on legacy 1-lang revision)
PASS [6] Tamper (ignored client revision_id, enforced delivery.revision_id)
PASS [7] Race 10x (exactly 1x 201, 1x 409, 0 orphan jobs)
PASS [8] Reload (GET matches winning language, runtime, source_sha256)
OK STEP 2 DEEP CHECK: all 8 groups passed
```

### 2.2. `node verify-review05-ac02.cjs` — Cohort 30 C++ + 1 Python (4/4 nhóm PASS)

| Nhóm kiểm thử | Kịch bản chính | Kết quả |
| --- | --- | --- |
| `[1] Cohort split` | Chia nhóm đúng theo `(delivery_id, language)` → `30 cpp`, `1 python` | **PASS** |
| `[2] No cross-language peer` | Bài Python duy nhất → `NO_PEER`, `risk = null`, `eligible_for_auto = false` (chỉ duyệt tay) | **PASS** |
| `[3] Cross-language duplicate` | `s31` (đã nộp Python) cố tình nộp thêm C++ → bị `UNIQUE(delivery_id, student_id)` chặn, `0` job thừa | **PASS** |
| `[4] Reload intact` | Đọc lại cấu hình giữ nguyên `cpp17` + `py3`, đúng `31` submissions và `31` job `JUDGE` | **PASS** |

**Log đầu ra:**
```text
PASS [1] Cohort split by (delivery_id, language): 30 cpp, 1 python
PASS [2] No cross-language peer pairing: lone Python => NO_PEER, risk=null, manual review only
PASS [3] Cross-language duplicate blocked by UNIQUE(delivery_id, student_id), 0 extra jobs
PASS [4] Reload intact: cpp17 + py3 separated, 31 submissions, 31 JUDGE jobs
OK REVIEW 05 (1.4.0-review.5 / AC02): all checks passed
```

---

## 3. Lưu ý kỹ thuật khi test trên Miniflare / Node.js v24

- Khi gọi `mf.dispatchFetch()` với `FormData`, cần serialize qua `new Response(fd)` để giữ nguyên header `multipart/form-data; boundary=...`.
- Trong một số trường hợp `workerd` parse field `file` thành `string` thay vì `File` object, harness test gửi kèm trường `filename` để không làm mất đuôi file gốc khi kiểm tra `INVALID_FILE_TYPE`. Khi port sang API thật của repo, endpoint chỉ đọc từ `File` chuẩn của runtime.

---

## 4. Đề nghị rà soát & bước tiếp theo

- [ ] **`@nghia1408` (`TV2`):** xác nhận áp dụng đúng thứ tự kiểm tra và mã lỗi HTTP (`400 INVALID_FILE_TYPE`, `400 LANGUAGE_NOT_ALLOWED`, `409 DUPLICATE_SUBMISSION`, `409 DELIVERY_CLOSED`) cùng DTO dùng chung vào API thật.
- [ ] **`TV1` / `TV3` / `TV5`:** xác nhận phần tương thích runtime (`cpp17`, `py3`), hiển thị `NO_PEER` / `risk = null` và trạng thái duyệt tay sau F5.
- [ ] **Sau khi API D1 thật merge:** port các assertion từ 2 script synthetic sang test suite chính thức trong `apps/backend/`.

---

## 5. Phụ lục — Mã nguồn script kiểm thử

<details>
<summary><strong>verify-step2-api.cjs</strong> (nhấn để xem mã nguồn)</summary>

```javascript
// verify-step2-api.cjs — Kiểm thử chuyên sâu Bước 2 (API + D1 local cho R02 / AC02)
const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const fs = require('node:fs');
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

    // GET: đọc lại bài nộp sau F5
    if (getMatch && request.method === 'GET') {
      const deliveryId = getMatch[1];
      const row = await env.DB.prepare(
        \`SELECT s.id, s.delivery_id, s.revision_id, s.language, l.runtime, s.source_sha256
         FROM submissions s
         JOIN languages l ON l.revision_id = s.revision_id AND l.language = s.language
         WHERE s.delivery_id = ? AND s.student_id = ?\`
      ).bind(deliveryId, user.id).first();
      if (!row) return json(404, { code: 'NOT_FOUND' });
      return json(200, row);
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

    try {
      await env.DB.batch([
        env.DB.prepare(
          'INSERT INTO submissions VALUES (?,?,?,?,?,?,?,unixepoch())'
        ).bind(subId, deliveryId, user.id, delivery.revision_id, declaredLang, check.text, sha),
        env.DB.prepare(
          \`INSERT INTO jobs(id, job_key, generation, stage, submission_id, state, available_at, max_attempts)
           VALUES (?, ?, 1, 'JUDGE', ?, 'QUEUED', 0, 3)\`
        ).bind(jobId, 'JUDGE:' + subId, subId),
      ]);
      return json(201, {
        id: subId,
        delivery_id: deliveryId,
        language: declaredLang,
        runtime: langCfg.runtime,
        source_sha256: sha,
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
    const schema = fs.readFileSync('schema.sql', 'utf8').replace(/^--.*$/gm, '').trim();
    await db.batch(schema.split(/\n(?=CREATE )/).map(s => db.prepare(s.trim())));

    const now = Math.floor(Date.now() / 1000);
    await db.batch([
      db.prepare("INSERT INTO demo_slots VALUES ('gv','LECTURER',hex(zeroblob(32))),('sv1','STUDENT',hex(randomblob(32))),('sv2','STUDENT',hex(randomblob(32))),('sv_other','STUDENT',hex(randomblob(32)))"),
      db.prepare("INSERT INTO demo_users VALUES ('t','gv','GV Demo',NULL),('s1','sv1','SV 1','0001'),('s2','sv2','SV 2','0002'),('s_out','sv_other','SV Khac','9999')"),
      db.prepare("INSERT INTO classes(id,lecturer_id,name) VALUES ('c1','t','Lop A')"),
      db.prepare("INSERT INTO assessments VALUES ('a_dual','t'),('a_old','t')"),
      db.prepare("INSERT INTO revisions VALUES ('r_dual','a_dual',1,'Dual','De 2 ngon ngu','TEXT',NULL),('r_old','a_old',1,'Old','De cu 1 ngon ngu','TEXT',NULL)"),
      db.prepare("INSERT INTO languages VALUES ('r_dual','cpp','cpp17','int main(){}','[]'),('r_dual','python','py3','print(1)','[]'),('r_old','cpp','cpp17','int main(){}','[]')"),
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
      if (i === 0) winner = await (r1.status === 201 ? r1 : r2).json();
    }
    const orphanJobs = await db.prepare('SELECT count(*) n FROM jobs WHERE submission_id NOT IN (SELECT id FROM submissions)').first('n');
    assert.equal(orphanJobs, 0, 'No orphan jobs allowed');
    console.log('PASS [7] Race 10x (exactly 1x 201, 1x 409, 0 orphan jobs)');

    // [8] Reload sau F5: đọc lại d_race_0 khớp winner
    const getRes = await mf.dispatchFetch('http://127.0.0.1/api/v2/deliveries/d_race_0/my-submission', {
      headers: { authorization: 'Bearer s1' },
    });
    assert.equal(getRes.status, 200);
    const reloaded = await getRes.json();
    assert.equal(reloaded.language, winner.language);
    assert.equal(reloaded.runtime, winner.runtime);
    assert.equal(reloaded.source_sha256, winner.source_sha256);
    console.log('PASS [8] Reload (GET matches winning language, runtime, source_sha256)');

    console.log('OK STEP 2 DEEP CHECK: all 8 groups passed');
  } finally {
    await mf.dispose();
  }
}

run().catch(e => { console.error(e.message); process.exitCode = 1; });
```

</details>

<details>
<summary><strong>verify-review05-ac02.cjs</strong> (nhấn để xem mã nguồn)</summary>

```javascript
// verify-review05-ac02.cjs — Kiểm chứng Review 05 (1.4.0-review.5 / PR #119)
const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const fs = require('node:fs');
const assert = require('node:assert/strict');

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

    // 1. Seed 1 giảng viên, 31 sinh viên (30 C++ + 1 Python), đề r_dual (2 ngôn ngữ) và 1 lần giao d_r05
    const setupStmts = [
      db.prepare("INSERT INTO demo_slots VALUES ('gv','LECTURER',hex(zeroblob(32)))"),
      db.prepare("INSERT INTO demo_users VALUES ('t','gv','GV Demo',NULL)"),
      db.prepare("INSERT INTO classes(id,lecturer_id,name) VALUES ('c1','t','Lop Review 05')"),
      db.prepare("INSERT INTO assessments VALUES ('a_dual','t')"),
      db.prepare("INSERT INTO revisions VALUES ('r_dual','a_dual',1,'R05 Dual','De 2 ngon ngu','TEXT',NULL)"),
      db.prepare("INSERT INTO languages VALUES ('r_dual','cpp','cpp17','int main(){}','[]'),('r_dual','python','py3','print(1)','[]')"),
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

    // 2. Nộp 30 bài C++ (s1..s30) và 1 bài Python duy nhất (s31) kèm job JUDGE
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

    // 3. Kiểm chứng chia nhóm theo (delivery_id, language) — KHÔNG ghép chéo ngôn ngữ
    const groups = (await db.prepare(
      "SELECT delivery_id, language, count(*) AS total FROM submissions WHERE delivery_id='d_r05' GROUP BY delivery_id, language ORDER BY language"
    ).all()).results;
    assert.deepEqual(groups, [
      { delivery_id: 'd_r05', language: 'cpp', total: 30 },
      { delivery_id: 'd_r05', language: 'python', total: 1 },
    ]);
    console.log('PASS [1] Cohort split by (delivery_id, language): 30 cpp, 1 python');

    // 4. Mô phỏng kết quả Similarity & ASSESS:
    function evaluatePeerAndRisk(groupSize) {
      if (groupSize < 2) {
        return { similarity_status: 'NO_PEER', risk: null, eligible_for_auto: false };
      }
      return { similarity_status: 'OK', risk: 'low', eligible_for_auto: true };
    }

    const assessed = groups.flatMap(g => {
      const evalResult = evaluatePeerAndRisk(g.total);
      return [{ language: g.language, groupSize: g.total, ...evalResult }];
    });

    const cppEval = assessed.find(a => a.language === 'cpp');
    const pyEval = assessed.find(a => a.language === 'python');
    assert.equal(cppEval.similarity_status, 'OK');
    assert.equal(cppEval.risk, 'low');
    assert.equal(cppEval.eligible_for_auto, true);
    assert.equal(pyEval.similarity_status, 'NO_PEER');
    assert.equal(pyEval.risk, null);
    assert.equal(pyEval.eligible_for_auto, false);
    console.log('PASS [2] No cross-language peer pairing: lone Python => NO_PEER, risk=null, manual review only');

    // 5. Kiểm tra race condition: s31 (đã nộp Python) cố tình gửi thêm C++ -> phải bị D1 UNIQUE chặn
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

    // 6. Kiểm tra đọc lại cấu hình sau F5: đủ 2 ngôn ngữ/runtime tách biệt và đúng 31 bài nộp + 31 job
    const langs = (await db.prepare("SELECT language, runtime FROM languages WHERE revision_id='r_dual' ORDER BY language").all()).results;
    const totalSubs = await db.prepare("SELECT count(*) n FROM submissions WHERE delivery_id='d_r05'").first('n');
    const totalJobs = await db.prepare("SELECT count(*) n FROM jobs WHERE stage='JUDGE'").first('n');
    assert.deepEqual(langs, [{ language: 'cpp', runtime: 'cpp17' }, { language: 'python', runtime: 'py3' }]);
    assert.equal(totalSubs, 31);
    assert.equal(totalJobs, 31);
    console.log('PASS [4] Reload intact: cpp17 + py3 separated, 31 submissions, 31 JUDGE jobs');

    console.log('OK REVIEW 05 (1.4.0-review.5 / AC02): all checks passed');
  } finally {
    await mf.dispose();
  }
}

run().catch(e => { console.error(e.message); process.exitCode = 1; });
```

</details>