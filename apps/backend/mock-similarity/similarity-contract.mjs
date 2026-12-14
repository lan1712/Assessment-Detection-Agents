// Contract v1 của Similarity (Nhóm 1.1) — chỉ chứa hằng số và validator, KHÔNG đổi contract bên ngoài.
export const POST_PATH = '/api/v1/similarity/scans';
export const RISK_LEVELS = ['low', 'medium', 'high'];

export const LANGUAGES = ['python', 'cpp']; // ASSUMED: mục 2.1 chỉ nêu "python"; "cpp" theo Judge (cần nhóm 1.1 xác nhận)
export const DEFAULT_RISK_THRESHOLDS = Object.freeze({ high: 70, medium: 40 }); // ngưỡng MÔ PHỎNG của mock, KHÔNG có trong contract

export class MalformedResponse extends Error {
  constructor(message, code = null) {
    super(message);
    this.name = 'MalformedResponse';
    this.code = code;
  }
}
const bad = (code, msg) => {
  throw new MalformedResponse(`${code}: ${msg}`, code);
};

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const isStr = (x) => typeof x === 'string';

// Mục 2.3: "high (hoặc vượt ngưỡng cài đặt)" => ngưỡng là cấu hình phía Nhóm 1.2, nên cho phép truyền vào.
export function riskLevel(score, t = DEFAULT_RISK_THRESHOLDS) {
  return score >= t.high ? 'high' : score >= t.medium ? 'medium' : 'low';
}

// Body POST theo mục 2.1 đề Nhóm 1.2: assignment_id, language, template_code, submissions[{submission_id, student_id, source_code}].
// Field thừa được bỏ qua. Giá trị language hợp lệ là giả định (xem LANGUAGES).
export function validatePostPayload(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'body_must_be_object';
  if (!isStr(p.assignment_id) || !p.assignment_id) return 'assignment_id_required';
  if (!LANGUAGES.includes(p.language)) return 'language_invalid';
  if (!isStr(p.template_code)) return 'template_code_required';
  if (!Array.isArray(p.submissions) || p.submissions.length === 0) return 'submissions_required';
  const seen = new Set();
  for (const s of p.submissions) {
    if (!s || !isStr(s.submission_id) || !s.submission_id || !isStr(s.student_id) || !s.student_id) {
      return 'submission_invalid';
    }
    if (!isStr(s.source_code) || !s.source_code.trim()) return 'source_code_required';
    if (seen.has(s.submission_id)) return 'duplicate_submission_id';
    seen.add(s.submission_id);
  }
  return null;
}

export function validatePostResponse(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new MalformedResponse('POST body không phải object');
  if (!isStr(body.scan_id) || !body.scan_id) throw new MalformedResponse('POST thiếu scan_id');
  if (body.status !== 'processing') throw new MalformedResponse(`POST status phải là 'processing', nhận ${JSON.stringify(body.status)}`);
  return body;
}

function validateResult(r, i) {
  const p = `results[${i}]`;
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new MalformedResponse(`${p} không phải object`);
  for (const k of ['submission_id', 'student_id', 'ai_explanation', 'report_url']) {
    if (!isStr(r[k])) throw new MalformedResponse(`${p}.${k} phải là string`);
  }
  if (!isNum(r.max_similarity)) throw new MalformedResponse(`${p}.max_similarity phải là số trong [0,100]`);
  if (r.max_similarity < 0 || r.max_similarity > 100) bad('SCORE_OUT_OF_RANGE', `${p}.max_similarity phải là số trong [0,100]`);
  const m = r.matched_with_submission_id;
  if (m !== null && !isStr(m)) throw new MalformedResponse(`${p}.matched_with_submission_id phải là string hoặc null`);
  if (!Array.isArray(r.matched_lines)) throw new MalformedResponse(`${p}.matched_lines phải là mảng`);
  r.matched_lines.forEach((ln, j) => {
    const ok = ln && Number.isInteger(ln.from_line) && Number.isInteger(ln.to_line) && ln.from_line >= 1 && ln.from_line <= ln.to_line;
    if (!ok) throw new MalformedResponse(`${p}.matched_lines[${j}] sai (cần from_line<=to_line, >=1)`);
  });
  if (!RISK_LEVELS.includes(r.risk_level)) throw new MalformedResponse(`${p}.risk_level phải thuộc ${JSON.stringify(RISK_LEVELS)}`);
  if (!r.report_url.trim()) bad('REPORT_URL_INVALID', `${p}.report_url rỗng`);
  // Quy tắc phía Nhóm 1.2: khớp CHECK của similarity_results trong schema_bootstrap_REVIEW.sql (bản REVIEW).
  if (m === null && !(r.max_similarity === 0 && r.matched_lines.length === 0)) {
    bad('NO_MATCH_REQUIRES_ZERO_AND_NO_LINES', `${p}: không có bài khớp thì max_similarity phải 0 và matched_lines rỗng`);
  }
  if (r.risk_level === 'high') {
    if (m === null) bad('HIGH_MISSING_MATCH', `${p}: risk high cần matched_with_submission_id`);
    if (r.matched_lines.length === 0) bad('HIGH_MISSING_LINES', `${p}: risk high cần matched_lines không rỗng`);
  }
}

// owners: { submission_id: student_id } để kiểm đúng chủ bài. status 'failed' là GIẢ ĐỊNH (contract không nêu).
export function validateScanResponse(body, scanId, expectedIds = null, owners = null) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new MalformedResponse('GET body không phải object');
  if (body.scan_id !== scanId) throw new MalformedResponse(`scan_id không khớp: ${JSON.stringify(body.scan_id)} != ${JSON.stringify(scanId)}`);
  if (body.status === 'processing' || body.status === 'failed') return body;
  if (body.status !== 'done') throw new MalformedResponse(`status không hợp lệ: ${JSON.stringify(body.status)}`);
  if (!Array.isArray(body.results)) throw new MalformedResponse('done nhưng results không phải mảng');
  body.results.forEach(validateResult);
  const ids = body.results.map((r) => r.submission_id);
  if (new Set(ids).size !== ids.length) bad('DUPLICATE_MEMBER', 'results có submission_id trùng');
  if (owners) {
    const wrong = body.results.filter((r) => r.submission_id in owners && owners[r.submission_id] !== r.student_id).map((r) => r.submission_id);
    if (wrong.length) bad('STUDENT_MISMATCH', `student_id sai chủ bài: ${JSON.stringify(wrong)}`);
  }
  if (expectedIds) {
    const got = new Set(ids);
    const want = new Set(expectedIds);
    const missing = [...want].filter((x) => !got.has(x)).sort();
    const extra = [...got].filter((x) => !want.has(x)).sort();
    if (missing.length || extra.length) {
      bad(extra.length ? 'UNEXPECTED_MEMBER' : 'MISSING_MEMBER', `results không khớp bài đã gửi: thiếu ${JSON.stringify(missing)}, thừa ${JSON.stringify(extra)}`);
    }
  }
  return body;
}
