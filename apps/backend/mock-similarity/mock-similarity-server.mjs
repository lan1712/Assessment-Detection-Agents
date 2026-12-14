// Mock Similarity (Nhóm 1.1) chạy local cho Issue #22. Không gọi Live, không cần package ngoài.
//
//   node mock-similarity-server.mjs --port 8099 [--polls 2] [--post-mode drop_after_store] [--get-mode stuck] [--scenario mixed]
//
// POST /api/v1/similarity/scans            -> 202 {"scan_id","status":"processing"}
// GET  /api/v1/similarity/scans/{scan_id}  -> 200 {"scan_id","status":"processing"} | {"scan_id","status":"done","results":[...]}
// GET  /reports/{scan_id}/{submission_id}  -> trang HTML báo cáo mẫu (đích của report_url, dùng cho demo #41)
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { POST_PATH, riskLevel, validatePostPayload, DEFAULT_RISK_THRESHOLDS } from './similarity-contract.mjs';

export const POST_MODES = ['ok', 'hang_after_store', 'drop_after_store', 'drop_before_store', 'http500_after_store', 'malformed_202', 'auth_401'];
// get-mode ngoài 'ok': lỗi truyền tải/cấu trúc, trạng thái 'failed' (GIẢ ĐỊNH, contract không nêu),
// 401, 429/503 (throttle*), và các biến thể kết quả sai (drop_member ... high_missing_lines)
export const GET_MODES = ['ok', 'hang', 'stuck', 'malformed_json', 'malformed_done', 'failed', 'auth_error', 'throttle', 'throttle_always',
  'drop_member', 'duplicate_member', 'student_mismatch', 'score_out_of_range', 'high_missing_lines'];
export const SCENARIOS = ['default', 'all_low', 'mixed'];
export const DEFAULT_REPORT_BASE = 'http://localhost:8099';

// Đúng JSON mẫu mục 2 đề nhóm 1.2
const SAMPLE = {
  submission_id: 'sub_001',
  student_id: 'SV01',
  max_similarity: 86.5,
  matched_with_submission_id: 'sub_014',
  matched_lines: [{ from_line: 12, to_line: 34 }],
  ai_explanation: 'Hai bài giống cấu trúc hàm đệ quy ở dòng 12–34...',
  risk_level: 'high',
};

// scenario: default = cặp mẫu sub_001/sub_014 (high) + các bài khác low | all_low = mọi bài low | mixed = low/medium/high theo thứ tự
export function buildResults(scanId, submissions, reportBase, { scenario = 'default', thresholds = DEFAULT_RISK_THRESHOLDS } = {}) {
  const hash = (sid) => crypto.createHash('sha256').update(sid).digest().readUInt32BE(0);
  const peerOf = (i) => (submissions.length > 1 ? submissions[(i + 1) % submissions.length].submission_id : null);
  return submissions.map((s, i) => {
    const sid = s.submission_id;
    let r;
    const hasPair = submissions.some((x) => x.submission_id === 'sub_001') && submissions.some((x) => x.submission_id === 'sub_014');
    if (scenario === 'default' && hasPair && sid === 'sub_001') r = structuredClone(SAMPLE);
    else if (scenario === 'default' && hasPair && sid === 'sub_014') r = { ...structuredClone(SAMPLE), submission_id: 'sub_014', matched_with_submission_id: 'sub_001' };
    else if (scenario === 'mixed' && submissions.length > 1 && i % 3 !== 0) {
      const high = i % 3 === 2;
      const score = high ? 86.5 : 55;
      r = {
        submission_id: sid, max_similarity: score, matched_with_submission_id: peerOf(i),
        matched_lines: [high ? { from_line: 12, to_line: 34 } : { from_line: 10, to_line: 20 }],
        ai_explanation: high ? 'Hai bài giống cấu trúc hàm đệ quy (dữ liệu mô phỏng).' : 'Có đoạn trùng cục bộ (dữ liệu mô phỏng).',
        risk_level: riskLevel(score, thresholds),
      };
    } else {
      // Bài thấp: có bài khớp thì đi kèm điểm nhỏ; đứng một mình thì 0 + không khớp (ck_similarity_results_2)
      const peer = peerOf(i);
      const score = peer ? Math.round((hash(sid) % 3000) / 10) / 10 : 0;
      r = {
        submission_id: sid, max_similarity: score, matched_with_submission_id: score > 0 ? peer : null, matched_lines: [],
        ai_explanation: 'Không phát hiện đoạn trùng đáng kể.',
        risk_level: riskLevel(score, thresholds),
      };
    }
    r.student_id = s.student_id;
    r.report_url = `${reportBase}/reports/${scanId}/${sid}`;
    return r;
  });
}

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function renderReport(scanId, r) {
  const lines = r.matched_lines.length ? r.matched_lines.map((l) => `dòng ${l.from_line}–${l.to_line}`).join(', ') : 'không có';
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Báo cáo tương đồng mẫu ${esc(r.submission_id)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:640px;margin:2rem auto;padding:0 1rem}.high{color:#b00020}.medium{color:#b26a00}.low{color:#1b7f3b}dt{font-weight:600;margin-top:.8rem}</style></head><body>
<h1>Báo cáo tương đồng (dữ liệu mẫu)</h1><p><em>Do Mock Similarity tạo ra, không phải kết quả thật.</em></p>
<dl><dt>Scan</dt><dd>${esc(scanId)}</dd><dt>Bài nộp</dt><dd>${esc(r.submission_id)} (${esc(r.student_id)})</dd>
<dt>Độ giống cao nhất</dt><dd>${esc(r.max_similarity)}%</dd>
<dt>Mức rủi ro</dt><dd class="${esc(r.risk_level)}">${esc(r.risk_level)}</dd>
<dt>Giống với bài</dt><dd>${esc(r.matched_with_submission_id ?? 'không có')}</dd>
<dt>Đoạn nghi chép</dt><dd>${esc(lines)}</dd><dt>Giải thích</dt><dd>${esc(r.ai_explanation)}</dd></dl></body></html>`;
}

export class MockSimilarityServer {
  constructor({ host = '127.0.0.1', port = 0, pollsBeforeDone = 2, postMode = 'ok', getMode = 'ok', hangMs = 2000, reportBase = null, scenario = 'default', riskThresholds = DEFAULT_RISK_THRESHOLDS, retryAfterS = 20, throttleCount = 2 } = {}) {
    this.host = host;
    this.port = port;
    this.pollsBeforeDone = pollsBeforeDone;
    this.postMode = postMode;
    this.getMode = getMode;
    this.hangMs = hangMs;
    this.reportBase = reportBase; // null = tự lấy theo cổng thực tế
    this.scenario = scenario;
    this.riskThresholds = riskThresholds;
    this.retryAfterS = retryAfterS;
    this.throttleCount = throttleCount;
    this.throttled = 0;
    this.scans = new Map();
    this.postCount = 0; // số POST server đã NHẬN VÀ LƯU
    this.getCount = 0;
    this.#seq = 0;
    this.#waiters = new Set();
    this.server = null;
  }

  #seq;
  #waiters;

  get baseUrl() {
    return `http://${this.host}:${this.port}`;
  }

  get #reportBase() {
    return this.reportBase ?? `http://localhost:${this.port}`;
  }

  async start() {
    if (!POST_MODES.includes(this.postMode) || !GET_MODES.includes(this.getMode) || !SCENARIOS.includes(this.scenario)) throw new Error('post/get mode không hợp lệ');
    this.server = http.createServer((req, res) => {
      this.#handle(req, res).catch(() => {
        if (!res.headersSent) this.#json(res, 500, { error: 'internal' });
        else res.destroy();
      });
    });
    await new Promise((resolve) => this.server.listen(this.port, this.host, resolve));
    this.port = this.server.address().port;
    return this;
  }

  async stop() {
    for (const wake of this.#waiters) wake();
    this.#waiters.clear();
    if (!this.server) return;
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
    this.server = null;
  }

  #hang(ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      const wake = () => {
        clearTimeout(timer);
        done();
      };
      const self = this;
      function done() {
        self.#waiters.delete(wake);
        resolve();
      }
      this.#waiters.add(wake);
    });
  }

  #json(res, code, obj, headers = {}) {
    this.#raw(res, code, JSON.stringify(obj), 'application/json; charset=utf-8', headers);
  }

  #raw(res, code, text, type, headers = {}) {
    const buf = Buffer.from(text, 'utf8');
    res.writeHead(code, { 'Content-Type': type, 'Content-Length': buf.length, ...headers });
    res.end(buf);
  }

  #store(payload) {
    this.#seq += 1;
    this.postCount += 1;
    const scanId = `scan_2026_${String(this.#seq).padStart(3, '0')}`;
    this.scans.set(scanId, { request: payload, polls: 0 });
    return scanId;
  }

  async #readBody(req) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    return Buffer.concat(chunks).toString('utf8');
  }

  async #handle(req, res) {
    const path = (req.url ?? '').split('?')[0];
    if (req.method === 'POST') return this.#post(req, res, path);
    if (req.method === 'GET') return this.#get(req, res, path);
    return this.#json(res, 405, { error: 'method_not_allowed' });
  }

  async #post(req, res, path) {
    const raw = await this.#readBody(req);
    if (path !== POST_PATH) return this.#json(res, 404, { error: 'not_found' });
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      return this.#json(res, 400, { error: 'invalid_json' });
    }
    const err = validatePostPayload(payload);
    if (err) return this.#json(res, 422, { error: err });
    const mode = this.postMode;
    if (mode === 'auth_401') return this.#json(res, 401, { error: 'unauthorized' });
    if (mode === 'drop_before_store') return req.socket.destroy();
    const scanId = this.#store(payload);
    if (mode === 'hang_after_store') {
      await this.#hang(this.hangMs);
      return req.socket.destroy();
    }
    if (mode === 'drop_after_store') return req.socket.destroy();
    if (mode === 'http500_after_store') return this.#json(res, 500, { error: 'internal' });
    if (mode === 'malformed_202') return this.#json(res, 202, { status: 'processing' }); // thiếu scan_id
    return this.#json(res, 202, { scan_id: scanId, status: 'processing' });
  }

  async #get(req, res, path) {
    let m = /^\/api\/v1\/similarity\/scans\/([A-Za-z0-9_-]+)$/.exec(path);
    if (m) return this.#getScan(req, res, m[1]);
    m = /^\/reports\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)$/.exec(path);
    if (m) return this.#getReport(res, m[1], m[2]);
    return this.#json(res, 404, { error: 'not_found' });
  }

  async #getScan(req, res, scanId) {
    this.getCount += 1;
    const mode = this.getMode;
    if (mode === 'hang') {
      await this.#hang(this.hangMs);
      return req.socket.destroy();
    }
    const scan = this.scans.get(scanId);
    if (!scan) return this.#json(res, 404, { error: 'scan_not_found' });
    if (mode === 'auth_error') return this.#json(res, 401, { error: 'unauthorized' });
    if (mode === 'throttle_always' || (mode === 'throttle' && this.throttled < this.throttleCount)) {
      this.throttled += 1;
      // lần lẻ: 429 + Retry-After; lần chẵn: 503 không Retry-After (hoặc luôn 429 nếu throttle_always)
      const first = mode === 'throttle_always' || this.throttled % 2 === 1;
      return first
        ? this.#json(res, mode === 'throttle_always' ? 503 : 429, { error: 'busy' }, { 'Retry-After': String(this.retryAfterS) })
        : this.#json(res, 503, { error: 'unavailable' });
    }
    scan.polls += 1;
    if (mode === 'malformed_json') return this.#raw(res, 200, '<html>bad gateway</html>', 'text/html');
    if (mode === 'stuck' || scan.polls <= this.pollsBeforeDone) return this.#json(res, 200, { scan_id: scanId, status: 'processing' });
    if (mode === 'malformed_done') return this.#json(res, 200, { scan_id: scanId, status: 'done', results: { sub_001: 'x' } });
    if (mode === 'failed') return this.#json(res, 200, { scan_id: scanId, status: 'failed' });
    const results = buildResults(scanId, scan.request.submissions, this.#reportBase, { scenario: this.scenario, thresholds: this.riskThresholds });
    if (mode === 'drop_member') results.pop();
    if (mode === 'duplicate_member') results.push(structuredClone(results[0]));
    if (mode === 'student_mismatch') results[0].student_id = 'SV99';
    if (mode === 'score_out_of_range') results[0].max_similarity = 120;
    if (mode === 'high_missing_lines') Object.assign(results[0], { risk_level: 'high', max_similarity: 86.5, matched_with_submission_id: results[0].matched_with_submission_id ?? 'sub_other', matched_lines: [] });
    return this.#json(res, 200, { scan_id: scanId, status: 'done', results });
  }

  #getReport(res, scanId, submissionId) {
    const scan = this.scans.get(scanId);
    const r = scan && buildResults(scanId, scan.request.submissions, this.#reportBase, { scenario: this.scenario, thresholds: this.riskThresholds }).find((x) => x.submission_id === submissionId);
    if (!r) return this.#json(res, 404, { error: 'report_not_found' });
    return this.#raw(res, 200, renderReport(scanId, r), 'text/html; charset=utf-8');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name, def) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : def;
  };
  const srv = await new MockSimilarityServer({
    port: Number(arg('port', 8099)),
    pollsBeforeDone: Number(arg('polls', 2)),
    postMode: arg('post-mode', 'ok'),
    getMode: arg('get-mode', 'ok'),
    scenario: arg('scenario', 'default'),
  }).start();
  console.log(`Mock Similarity: ${srv.baseUrl}${POST_PATH}  (Ctrl+C để dừng)`);
  process.on('SIGINT', async () => {
    await srv.stop();
    process.exit(0);
  });
}
