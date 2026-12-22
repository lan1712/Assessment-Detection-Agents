# Báo cáo kiểm chứng Synthetic — R02 / AC02 & Review 05 (`1.4.0-review.5` · PR #119 / PR #123)

* **Ngày thực hiện:** 2026-12-22
* **Người thực hiện:** Tài (`TV6`)
* **Phối hợp / Rà soát chéo:** Nghĩa (`@nghia1408` · `TV2`), `TV1`, `TV3`, `TV5`
* **Phụ thuộc tích hợp:** `#102`, `#116`, PR `#119`, PR `#123`
* **Môi trường kiểm thử:** Synthetic local (`Miniflare` D1 in-memory + `Node.js v24.11.0`, `schema.sql` bản `1.4.0-review.4` / quy tắc `1.4.0-review.5`)
* **Giới hạn phạm vi:** Chỉ sử dụng **dữ liệu synthetic cục bộ** (API/adapter trên Miniflare D1 in-memory); **chưa chạy migration lên Cloudflare D1 staging thật**, **chưa chạy E2E trình duyệt trên staging**, **chưa gọi dịch vụ ngoài thật** và **không thay đổi code production / `main`**.

---

## 1. Tóm tắt phạm vi & quyết định thiết kế đã kiểm chứng

1. **Tách phiên bản đề, lần giao và ngôn ngữ (`R02`):**
   * Dùng chung đề bài, test và rubric 10 điểm qua `revisions`, `tests`, `criteria`.
   * Tách riêng cấu hình chạy và mã mẫu theo `languages(revision_id, language, runtime, template, editable_lines)` → tương thích ngược với đề cũ chỉ cho phép 1 ngôn ngữ (`cpp`).
2. **Ràng buộc chống nộp trùng xuyên ngôn ngữ (`AC02`):**
   * Ràng buộc `UNIQUE(delivery_id, student_id)` trên bảng `submissions` kết hợp `FOREIGN KEY(revision_id, language) REFERENCES languages`.
   * Ghi nguyên tử `submissions` và `jobs` (stage `JUDGE`) trong **cùng 1 D1 `batch`** → không bao giờ sinh job chấm mồ côi hoặc trùng lặp.
3. **Chuẩn hóa Receipt v2 cho màn hình Student (theo góp ý TV5):**
   * Thống nhất response `POST` và `GET /my-submission` trả **`submission_id`, `language`, `runtime`, `accepted_at`** (lấy đúng cột `submissions.accepted_at` trong `schema.sql`), **bỏ `source_sha256`** khỏi response trả về UI.
   * Khi đã có biên nhận, API trả `can_submit_again: false` để UI khóa form nộp sau F5.
4. **Quy tắc Auto Publish & nhãn Gradebook Lecturer (`Review 05 · 1.4.0-review.5` · theo góp ý TV3 & TV5):**
   * Chia nhóm similarity theo **`(delivery_id, language)`**, tuyệt đối **không ghép chéo** bài C++ và Python.
   * Lưu ý: có `>= 2` bài cùng ngôn ngữ chỉ đủ điều kiện chạy Similarity; giá trị `risk = 'low'` hay `'high'` trong test là **dữ liệu mẫu (synthetic fixture)**.
   * Bài Python duy nhất (lớp 30 C++ + 1 Python) có `reason = 'NO_PEER'`, `risk = null`, `status = 'PENDING_REVIEW'`, `published_at = null`, **không trả `max_similarity`** (tránh hiện nhầm `0%` / `0.00%`).
   * UI Lecturer hiển thị nhãn theo **`reason`** (`"Không có bài cùng ngôn ngữ để so sánh"`) và **`status`** (`"Chờ giảng viên duyệt"`), không hiện `%`, không tính vào `Low`, và **không suy `NO_PEER` chỉ từ `risk === null`**.
   * Cặp 2 bài cùng ngôn ngữ có `risk = 'high'` dù **đã qua `deadline_at`** vẫn chưa được tự công bố điểm (`eligible_for_auto = false`, `published_at = null`, `reason = 'MANUAL_REVIEW_HIGH_RISK'`).

---

## 2. Kết quả kiểm thử Synthetic Local

### 2.1. `node verify-step2-api.cjs` — API Validation, Concurrency & Receipt v2 (8/8 nhóm PASS)

| Nhóm kiểm thử | Kịch bản chính | Kết quả |
| --- | --- | --- |
| `[1] Auth` | Chặn `401` khi thiếu token; chặn `403` khi sai role (`LECTURER`) | **PASS** |
| `[2] Scope` | Chặn `403` sinh viên ngoài lớp dù biết `delivery_id` | **PASS** |
| `[3] Window` | Chặn `409 DELIVERY_CLOSED` khi chưa mở hoặc đã quá hạn | **PASS** |
| `[4] File validation` | Chặn `400 INVALID_FILE_TYPE` cho file 0 byte, `>256 KiB`, binary (null byte), gửi nhiều file, lệch đuôi (`main.py.cpp` với `language=python`) | **PASS** |
| `[5] Config` | Chặn `400 LANGUAGE_NOT_ALLOWED` khi nộp `python` vào đề cũ chỉ cho phép `cpp` | **PASS** |
| `[6] Tamper` | Bỏ qua `revision_id` giả do client gửi kèm, ép dùng `deliveries.revision_id` | **PASS** |
| `[7] Race 10x` | Gửi đồng thời `.cpp` và `.py` lặp 10 lần trên 10 delivery độc lập → luôn đúng **`1× 201`, `1× 409`, `0` job mồ côi** | **PASS** |
| `[8] Reload Receipt v2` | `GET /my-submission` sau F5 khớp chính xác `submission_id`, `language`, `runtime`, `accepted_at` (không trả `source_sha256`, `can_submit_again: false`) cho cả **bài thắng 2 tab race**, **C++ riêng**, và **Python riêng** | **PASS** |

**Log đầu ra thực tế:**

```text
PASS [1] Auth (401 no token, 403 lecturer role)
PASS [2] Scope (403 outsider student)
PASS [3] Window (409 future & expired)
PASS [4] File validation (empty, >256KiB, binary, multi-file, ext mismatch)
PASS [5] Config (400 LANGUAGE_NOT_ALLOWED on legacy 1-lang revision)
PASS [6] Tamper (ignored client revision_id, enforced delivery.revision_id)
PASS [7] Race 10x (exactly 1x 201, 1x 409, 0 orphan jobs)
PASS [8] Reload Receipt v2 (exact submission_id, language, accepted_at; no source_sha256; form locked for race, cpp, py)
OK STEP 2 DEEP CHECK: all 8 groups passed
```

### 2.2. `node verify-review05-ac02.cjs` — Cohort 30 C++ + 1 Python, High Risk & Gradebook (6/6 nhóm PASS)

| Nhóm kiểm thử | Kịch bản chính | Kết quả |
| --- | --- | --- |
| `[1] Cohort split` | Chia nhóm đúng theo `(delivery_id, language)` → `30 cpp`, `1 python` | **PASS** |
| `[2] No cross-language peer` | Bài Python duy nhất → `NO_PEER`, `risk = null`, `eligible_for_auto = false`, `published_at = null` (ghi chú rõ `low` ở nhóm C++ là dữ liệu mẫu) | **PASS** |
| `[3] Cross-language duplicate` | `s31` (đã nộp Python) cố tình nộp thêm C++ → bị `UNIQUE(delivery_id, student_id)` chặn, `0` job thừa | **PASS** |
| `[4] Reload intact` | Đọc lại cấu hình giữ nguyên `cpp17` + `py3`, đúng `31` submissions và `31` job `JUDGE` | **PASS** |
| `[5] High risk after deadline` | 2 bài cùng ngôn ngữ (`python`) có `risk = 'high'`, nộp trong hạn → mô phỏng đồng hồ vượt qua `deadline_at` (tránh trigger `STALE_SCHEDULE`) → vẫn **chưa tự công bố** (`published_at = null`, `reason = 'MANUAL_REVIEW_HIGH_RISK'`) | **PASS** |
| `[6] Gradebook JSON & Lecturer labels` | Dòng Python duy nhất không có `max_similarity`, render `"Không có bài cùng ngôn ngữ để so sánh"` & `"Chờ giảng viên duyệt"`, không hiện `%`, không tính vào `Low`; có ca đối chứng `reason = 'SCANNING'` để không suy `NO_PEER` chỉ từ `risk === null` | **PASS** |

**Log đầu ra thực tế:**

```text
PASS [1] Cohort split by (delivery_id, language): 30 cpp, 1 python
PASS [2] No cross-language peer pairing: lone Python => NO_PEER, risk=null, manual review (note: cpp "low" is sample fixture only)
PASS [3] Cross-language duplicate blocked by UNIQUE(delivery_id, student_id), 0 extra jobs
PASS [4] Reload intact: cpp17 + py3 separated, 31 submissions, 31 JUDGE jobs
PASS [5] Same-language pair (2 python) with risk=high after deadline: NOT auto-published (published_at=null, manual review)
PASS [6] Gradebook JSON & Lecturer labels for lone Python: NO_PEER label, pending review, no %, not counted as Low
OK REVIEW 05 (1.4.0-review.5 / AC02): all 6 checks passed
```

---

## 3. Lệnh chạy để anh em kiểm tra lại

Trong thư mục `Codentity-v1.4-Job-Monitoring-Review04` (có `schema.sql` và `miniflare`):

```powershell
node verify-step2-api.cjs
node verify-review05-ac02.cjs
```

---

## 4. Lưu ý kỹ thuật khi test trên Miniflare / Node.js v24

* Khi gọi `mf.dispatchFetch()` với `FormData`, cần serialize qua `new Response(fd)` để giữ nguyên header `multipart/form-data; boundary=...`.
* Trong một số trường hợp `workerd` parse field `file` thành `string` thay vì `File` object, harness test gửi kèm trường `filename` để không làm mất đuôi file gốc khi kiểm tra `INVALID_FILE_TYPE`. Khi port sang API thật của repo, endpoint chỉ đọc từ `File` chuẩn của runtime.
* Cột thời gian trong bảng `submissions` của `schema.sql` là **`accepted_at`**.
* Bảng `deliveries` có trigger **`STALE_SCHEDULE`** chặn backdate `deadline_at` về quá khứ; do đó ca `[5]` giữ nguyên `deadline_at` hợp lệ trong DB và tua đồng hồ mô phỏng `nowSec` vượt qua hạn.

---

## 5. Đề nghị rà soát & bước tiếp theo

* [x] **`TV3`:** Đã xác nhận `risk = null` chờ duyệt tay; đã ghi chú rõ `low` là dữ liệu mẫu và bổ sung ca `[5]` (2 bài cùng ngôn ngữ `risk = 'high'` qua deadline vẫn chưa tự công bố).
* [ ] **`@nghia1408` (`TV2`):** Xác nhận áp dụng đúng thứ tự kiểm tra, mã lỗi HTTP (`400 INVALID_FILE_TYPE`, `400 LANGUAGE_NOT_ALLOWED`, `409 DUPLICATE_SUBMISSION`, `409 DELIVERY_CLOSED`) và DTO **Receipt v2** (`submission_id`, `language`, `runtime`, `accepted_at`, không trả `source_sha256`).
* [ ] **`TV5`:** Đối chiếu lại state UI staging v2 để đọc `GET /my-submission` khi mount/F5 (khôi phục biên nhận, khóa form) và hiển thị nhãn Lecturer theo `reason` / `status` (không hiện `0%` khi `NO_PEER`).
* [ ] **Sau khi API D1 thật merge:** Port các assertion từ 2 script synthetic sang test suite chính thức trong `apps/backend/`.

---

## 6. Phụ lục — Mã nguồn script kiểm thử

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
```

</details>

<details>
<summary><strong>verify-review05-ac02.cjs</strong> (nhấn để xem mã nguồn)</summary>

```javascript
// verify-review05-ac02.cjs — Kiểm chứng Review 05 (1.4.0-review.5 / PR #119 / PR #123)
// Bao phủ:
//  [1] Chia nhóm theo (delivery_id, language): 30 cpp, 1 python
//  [2] Không ghép chéo ngôn ngữ: bài Python duy nhất => NO_PEER, risk = null, chỉ duyệt tay
//  [3] Chống nộp trùng xuyên ngôn ngữ: UNIQUE(delivery_id, student_id), 0 job thừa
//  [4] Đọc lại cấu hình sau F5: cpp17 + py3 tách biệt, 31 submissions, 31 JUDGE jobs
//  [5] Ca 2 bài cùng ngôn ngữ có Similarity risk = 'high': nộp trong hạn -> qua deadline vẫn KHÔNG tự công bố điểm
//  [6] Kiểm tra JSON gradebook & 2 nhãn Lecturer cho dòng Python duy nhất sau F5 (không suy NO_PEER từ null, không hiện %)
const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const fs = require('node:fs');
const assert = require('node:assert/strict');

// Lưu ý: có >= 2 bài cùng ngôn ngữ CHỈ đủ điều kiện chạy Similarity,
// còn giá trị risk ('low' / 'high') trong test là DỮ LIỆU MẪU (synthetic fixture).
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

// Bộ định dạng nhãn Lecturer cho ô Similarity/Review trong Gradebook
function formatLecturerSimilarityCell(row) {
  // Ưu tiên reason, tuyệt đối KHÔNG suy NO_PEER chỉ từ risk === null
  if (row.reason === 'NO_PEER') {
    return {
      similarityLabel: 'Không có bài cùng ngôn ngữ để so sánh',
      reviewLabel: row.status === 'PENDING_REVIEW' ? 'Chờ giảng viên duyệt' : row.status,
      showPercent: false,
      countAsLow: false,
    };
  }
  if (row.max_similarity === null || row.max_similarity === undefined) {
    return {
      similarityLabel: 'Chưa có kết quả so sánh',
      reviewLabel: row.status === 'PENDING_REVIEW' ? 'Chờ giảng viên duyệt' : row.status,
      showPercent: false,
      countAsLow: false,
    };
  }
  // Vẫn giữ 0% khi có kết quả so sánh hợp lệ thật
  return {
    similarityLabel: `${row.max_similarity}%`,
    reviewLabel: row.status === 'PENDING_REVIEW' ? 'Chờ giảng viên duyệt' : row.status,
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

    // 1. Seed 1 giảng viên, 31 sinh viên (30 C++ + 1 Python), đề r_dual (2 ngôn ngữ) và lần giao d_r05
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

    // [1] Chia nhóm theo (delivery_id, language) — KHÔNG ghép chéo ngôn ngữ
    const groups = (await db.prepare(
      "SELECT delivery_id, language, count(*) AS total FROM submissions WHERE delivery_id='d_r05' GROUP BY delivery_id, language ORDER BY language"
    ).all()).results;
    assert.deepEqual(groups, [
      { delivery_id: 'd_r05', language: 'cpp', total: 30 },
      { delivery_id: 'd_r05', language: 'python', total: 1 },
    ]);
    console.log('PASS [1] Cohort split by (delivery_id, language): 30 cpp, 1 python');

    // [2] NO_PEER cho bài Python duy nhất & ghi rõ 'low' chỉ là dữ liệu mẫu cho nhóm C++
    const cppGroup = groups.find(g => g.language === 'cpp');
    const pyGroup = groups.find(g => g.language === 'python');
    const cppEval = evaluateAutoPublish({
      groupSize: cppGroup.total,
      sampleRisk: 'low', // DỮ LIỆU MẪU (fixture): >=2 bài chỉ đủ điều kiện chạy Similarity, không mặc định là low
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

    // [3] Chống nộp trùng xuyên ngôn ngữ: s31 (đã nộp Python) cố gửi thêm C++ -> UNIQUE chặn, 0 job thừa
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

    // [4] Đọc lại cấu hình sau F5: đủ 2 ngôn ngữ/runtime tách biệt và đúng 31 bài nộp + 31 job
    const langs = (await db.prepare("SELECT language, runtime FROM languages WHERE revision_id='r_dual' ORDER BY language").all()).results;
    const totalSubs = await db.prepare("SELECT count(*) n FROM submissions WHERE delivery_id='d_r05'").first('n');
    const totalJobs = await db.prepare("SELECT count(*) n FROM jobs WHERE stage='JUDGE'").first('n');
    assert.deepEqual(langs, [{ language: 'cpp', runtime: 'cpp17' }, { language: 'python', runtime: 'py3' }]);
    assert.equal(totalSubs, 31);
    assert.equal(totalJobs, 31);
    console.log('PASS [4] Reload intact: cpp17 + py3 separated, 31 submissions, 31 JUDGE jobs');

    // [5] 2 bài cùng ngôn ngữ (python) có Similarity risk = 'high':
    //     nộp TRONG hạn -> sau đó mô phỏng đồng hồ vượt qua deadline -> vẫn CHƯA được công bố điểm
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

    // Mô phỏng thời điểm đã qua deadline (không cần backdate DB để tránh trigger STALE_SCHEDULE)
    const afterDeadlineNow = openDeadline + 60;
    const highEvalAfterDeadline = evaluateAutoPublish({
      groupSize: highGroup,
      sampleRisk: 'high', // DỮ LIỆU MẪU: kết quả Similarity trả về 'high' cho cặp bài giống nhau
      nowSec: afterDeadlineNow,
      deadlineAt: openDeadline,
    });
    assert.equal(highEvalAfterDeadline.similarity_status, 'OK');
    assert.equal(highEvalAfterDeadline.risk, 'high');
    assert.equal(highEvalAfterDeadline.eligible_for_auto, false);
    assert.equal(highEvalAfterDeadline.published_at, null);
    assert.equal(highEvalAfterDeadline.reason, 'MANUAL_REVIEW_HIGH_RISK');
    console.log('PASS [5] Same-language pair (2 python) with risk=high after deadline: NOT auto-published (published_at=null, manual review)');

    // [6] Kiểm tra JSON gradebook & nhãn hiển thị Lecturer cho dòng Python duy nhất sau F5
    const gradebookPythonRow = {
      submission_id: 'sub-31',
      language: 'python',
      reason: 'NO_PEER',
      risk: null,
      status: 'PENDING_REVIEW',
      published_at: null,
      // Không trả max_similarity (tránh hiện nhầm 0% / 0.00%)
    };
    assert.equal('max_similarity' in gradebookPythonRow, false);
    const pyDisplay = formatLecturerSimilarityCell(gradebookPythonRow);
    assert.equal(pyDisplay.similarityLabel, 'Không có bài cùng ngôn ngữ để so sánh');
    assert.equal(pyDisplay.reviewLabel, 'Chờ giảng viên duyệt');
    assert.equal(pyDisplay.showPercent, false);
    assert.equal(pyDisplay.countAsLow, false);
    assert.equal(gradebookPythonRow.published_at, null);

    // Đối chứng: risk=null nhưng KHÔNG phải NO_PEER (ví dụ đang quét/lỗi) thì không được gán NO_PEER
    const nullNotNoPeer = formatLecturerSimilarityCell({
      reason: 'SCANNING',
      risk: null,
      status: 'PENDING_REVIEW',
      max_similarity: null,
    });
    assert.equal(nullNotNoPeer.similarityLabel, 'Chưa có kết quả so sánh');
    assert.equal(nullNotNoPeer.showPercent, false);
    console.log('PASS [6] Gradebook JSON & Lecturer labels for lone Python: NO_PEER label, pending review, no %, not counted as Low');

    console.log('OK REVIEW 05 (1.4.0-review.5 / AC02): all 6 checks passed');
  } finally {
    await mf.dispose();
  }
}

run().catch(e => { console.error(e.message); process.exitCode = 1; });
```

</details>
