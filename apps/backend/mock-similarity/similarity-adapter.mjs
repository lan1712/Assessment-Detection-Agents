// Adapter gọi Similarity (Nhóm 1.1). Dùng với Mock; mặc định CHẶN mọi host không phải loopback (không gọi Live).
//
// Quy tắc an toàn khi POST:
//  - Lỗi trước khi kết nối được            -> POST_FAILED_NOT_SENT (chắc chắn chưa gửi, được gửi lại)
//  - Sau khi đã gửi: timeout / đứt kết nối / 5xx / 202 sai cấu trúc -> POST_UNKNOWN
//    => KHÔNG tự gửi lại. Lối thoát duy nhất đều do người xác nhận:
//       resolveUnknown(job, scanId)  hoặc  resend(job, { confirmNotReceived: true })
//  - Process chết giữa lúc đang POST (đã ghi ý định, chưa ghi kết quả) -> khi loadJobs() coi là POST_UNKNOWN.
//
// Bền vững (tùy chọn stateFile): lưu trạng thái job, scan_id, hạn poll, số lỗi GET liên tiếp. KHÔNG lưu source_code.
import fs from 'node:fs';
import http from 'node:http';
import { POST_PATH, validatePostResponse, validateScanResponse, MalformedResponse } from './similarity-contract.mjs';

export { MalformedResponse };

export const PROFILE_ID = 'similarity-mock-v1';

export const JobState = Object.freeze({
  NEW: 'NEW',
  POST_FAILED_NOT_SENT: 'POST_FAILED_NOT_SENT',
  POST_REJECTED: 'POST_REJECTED',
  POST_UNKNOWN: 'POST_UNKNOWN',
  PROCESSING: 'PROCESSING',
  DONE: 'DONE',
  TIMEOUT: 'TIMEOUT',
  FAILED: 'FAILED',
});

const TERMINAL = new Set([JobState.DONE, JobState.FAILED, JobState.TIMEOUT, JobState.POST_REJECTED, JobState.POST_FAILED_NOT_SENT]);

export class SimilarityError extends Error {
  constructor(message) {
    super(message);
    this.name = this.constructor.name;
  }
}
export class LiveCallBlocked extends SimilarityError {}
export class PostNotSent extends SimilarityError {}
export class PostRejected extends SimilarityError {
  constructor(status, body) {
    super(`POST bị từ chối: HTTP ${status} ${body}`);
    this.status = status;
    this.body = body;
  }
}
export class PostUnknown extends SimilarityError {
  constructor(job, reason) {
    super(`POST_UNKNOWN (${reason}) - không tự gửi lại; dùng resolveUnknown() hoặc resend({confirmNotReceived:true})`);
    this.job = job;
    this.reason = reason;
  }
}
export class ScanNotFound extends SimilarityError {}
export class ScanTimeout extends SimilarityError {
  constructor(reason) {
    super(`scan timeout: ${reason}`);
    this.reason = reason;
  }
}
export class ScanTransportError extends SimilarityError {}
export class AuthError extends SimilarityError {
  constructor(status) {
    super(`xác thực thất bại: HTTP ${status} (dừng, sửa cấu hình)`);
    this.status = status;
  }
}
export class RemoteFailed extends SimilarityError {}

class NotSentSignal extends Error {}
class LostSignal extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

// Chỉ hỗ trợ Retry-After dạng số giây (dạng HTTP-date bị bỏ qua, dùng backoff).
function parseRetryAfterMs(v) {
  return typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) * 1000 : null;
}

export class Job {
  constructor(localId, assignmentId, submissionIds, owners = {}) {
    this.local_id = localId;
    this.assignment_id = assignmentId;
    this.submission_ids = [...submissionIds];
    this.owners = { ...owners }; // submission_id -> student_id (kiểm đúng chủ bài)
    this.state = JobState.NEW;
    this.scan_id = null;
    this.error = null;
    this.history = [JobState.NEW];
    this.meta = {
      attempt_no: 0, requested_at: null, poll_deadline_at: null, poll_error_count: 0, completed_at: null,
      post_in_flight: false, recovery: null, recovery_evidence: null, attempt_history: [],
    };
  }

  setState(state, error = null) {
    this.state = state;
    this.history.push(state);
    this.error = error;
  }

  // Dạng bàn giao fixture (không đổi so với bản trước).
  toJSON() {
    return {
      local_id: this.local_id,
      assignment_id: this.assignment_id,
      submission_ids: [...this.submission_ids],
      state: this.state,
      scan_id: this.scan_id,
      error: this.error,
      history: [...this.history],
    };
  }

  toRecord() {
    return { ...this.toJSON(), owners: { ...this.owners }, meta: structuredClone(this.meta) };
  }

  static fromRecord(rec) {
    const j = new Job(rec.local_id, rec.assignment_id, rec.submission_ids, rec.owners);
    Object.assign(j, { state: rec.state, scan_id: rec.scan_id, error: rec.error, history: [...rec.history] });
    j.meta = { ...j.meta, ...structuredClone(rec.meta) };
    return j;
  }
}

// ---- ánh xạ sang scan_attempts.status (schema_bootstrap_REVIEW.sql). ĐÂY LÀ GIẢ ĐỊNH A7, cần owner xác nhận.
export function dbStatus(job) {
  switch (job.state) {
    case JobState.NEW: return 'PENDING';
    case JobState.POST_UNKNOWN: return 'POST_UNKNOWN';
    case JobState.PROCESSING: return 'PROCESSING';
    case JobState.DONE: return 'DONE';
    case JobState.FAILED: return job.error === 'remote_failed' ? 'FAILED' : 'TECHNICAL_FAILED';
    default: return 'TECHNICAL_FAILED'; // TIMEOUT, POST_REJECTED, POST_FAILED_NOT_SENT
  }
}

export function toAttemptRow(job, { attemptId, scanBatchId, providerEndpointId, sourceMode = 'MOCK' }) {
  const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());
  const m = /^malformed_get_response: ([A-Z_]+):/.exec(job.error ?? '');
  return {
    id: attemptId, scan_batch_id: scanBatchId, attempt_no: job.meta.attempt_no, source_mode: sourceMode,
    remote_scan_id: job.scan_id, status: dbStatus(job), requested_at: iso(job.meta.requested_at),
    poll_deadline_at: iso(job.meta.poll_deadline_at), poll_error_count: job.meta.poll_error_count,
    completed_at: iso(job.meta.completed_at),
    error_code: job.error ? (m ? m[1] : String(job.error).split(':')[0]) : null, error_message: null,
    provider_endpoint_id: providerEndpointId,
    recovery_json: {
      internal_state: job.state, recovery: job.meta.recovery, evidence: job.meta.recovery_evidence,
      history: structuredClone(job.meta.attempt_history),
    },
  };
}

export class SimilarityAdapter {
  #payloads = new Map();
  #results = new Map();
  #jobs = new Map();
  #seq = 0;

  constructor(baseUrl, {
    requestTimeoutMs = 5000,
    pollIntervalMs = 3000,
    pollDeadlineMs = 900000, // 15 phút (MOCK-10 "15min stop")
    maxGetRetries = 2,
    maxThrottleRetries = 5,
    backoffBaseMs = 5000,
    backoffMaxMs = 60000,
    stateFile = null,
    profileId = PROFILE_ID,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    now = () => Date.now(),
    logger = () => {},
    allowNonLocal = false,
  } = {}) {
    if (!(pollIntervalMs >= 3000 && pollIntervalMs <= 5000)) throw new RangeError('pollIntervalMs phải trong khoảng 3000–5000');
    const u = new URL(baseUrl);
    if (!allowNonLocal && !LOOPBACK.has(u.hostname)) {
      throw new LiveCallBlocked(`Chặn host ${u.hostname}: adapter chỉ gọi mock local (đặt allowNonLocal:true nếu thật sự cần)`);
    }
    this.host = u.hostname;
    this.port = Number(u.port || 80);
    Object.assign(this, { requestTimeoutMs, pollIntervalMs, pollDeadlineMs, maxGetRetries, maxThrottleRetries, backoffBaseMs, backoffMaxMs, stateFile, profileId });
    this._sleep = sleep;
    this._now = now;
    this._logger = logger;
  }

  #log(level, event, job, fields = {}) {
    this._logger(level, event, { job: job.local_id, state: job.state, scan_id: job.scan_id, ...fields });
  }

  // ---------- lưu bền ----------
  #persist() {
    if (!this.stateFile) return;
    const doc = { version: 1, profile_id: this.profileId, jobs: [...this.#jobs.values()].map((j) => j.toRecord()) };
    const tmp = `${this.stateFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(doc, null, 2), 'utf8');
    fs.renameSync(tmp, this.stateFile);
  }

  #set(job, state, error = null) {
    job.setState(state, error);
    if (TERMINAL.has(state)) job.meta.completed_at = this._now();
    this.#persist();
  }

  // Nạp lại job sau restart. Job đang POST dở (post_in_flight) => POST_UNKNOWN, KHÔNG gửi lại.
  loadJobs() {
    if (!this.stateFile || !fs.existsSync(this.stateFile)) return [];
    const doc = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
    if (doc.profile_id !== this.profileId) throw new SimilarityError(`profile không khớp: ${doc.profile_id} != ${this.profileId}`);
    const jobs = doc.jobs.map((rec) => Job.fromRecord(rec));
    for (const job of jobs) {
      this.#jobs.set(job.local_id, job);
      this.#seq = Math.max(this.#seq, Number(job.local_id.split('_')[1]) || 0);
      if (job.meta.post_in_flight && job.state === JobState.NEW) {
        job.meta.post_in_flight = false;
        this.#set(job, JobState.POST_UNKNOWN, 'crash_during_post');
        this.#log('warn', 'post_unknown', job, { reason: 'crash_during_post', auto_resend: false, action: 'cần resolveUnknown(scanId) hoặc resend({confirmNotReceived:true})' });
      }
    }
    return jobs;
  }

  #request(method, path, body) {
    return new Promise((resolve, reject) => {
      const data = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
      let connected = false;
      const headers = { Accept: 'application/json' };
      if (data) Object.assign(headers, { 'Content-Type': 'application/json', 'Content-Length': data.length });
      const req = http.request({ host: this.host, port: this.port, method, path, headers, agent: false, timeout: this.requestTimeoutMs }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
        res.on('error', () => reject(new LostSignal('connection_lost')));
        res.on('close', () => {
          if (!res.complete) reject(new LostSignal('connection_lost'));
        });
      });
      req.on('socket', (s) => {
        if (s.connecting) s.once('connect', () => { connected = true; });
        else connected = true;
      });
      req.on('timeout', () => req.destroy(Object.assign(new Error('client timeout'), { clientTimeout: true })));
      req.on('error', (e) => {
        if (!connected) reject(new NotSentSignal(e.message)); // chưa kết nối -> chưa gửi byte nào
        else reject(new LostSignal(e.clientTimeout ? 'timeout' : 'connection_lost'));
      });
      if (data) req.write(data);
      req.end();
    });
  }

  // ---------- POST ----------
  // Body theo mục 2.1: assignment_id, language, template_code, submissions[{submission_id, student_id, source_code}].
  async submit(assignmentId, submissions, { language = 'python', templateCode = '' } = {}) {
    this.#seq += 1;
    const owners = Object.fromEntries(submissions.map((s) => [s.submission_id, s.student_id]));
    const job = new Job(`job_${String(this.#seq).padStart(3, '0')}`, assignmentId, submissions.map((s) => s.submission_id), owners);
    this.#jobs.set(job.local_id, job);
    this.#payloads.set(job.local_id, { assignment_id: assignmentId, language, template_code: templateCode, submissions });
    await this.#post(job);
    return job;
  }

  #markUnknown(job, reason) {
    this.#set(job, JobState.POST_UNKNOWN, reason);
    this.#log('warn', 'post_unknown', job, {
      reason,
      auto_resend: false,
      action: 'cần resolveUnknown(scanId) hoặc resend({confirmNotReceived:true})',
    });
    throw new PostUnknown(job, reason);
  }

  async #post(job) {
    job.meta.attempt_no += 1;
    job.meta.requested_at = this._now();
    job.meta.post_in_flight = true; // ghi ý định TRƯỚC khi gửi
    this.#persist();
    this.#log('info', 'post_start', job, { attempt_no: job.meta.attempt_no });
    let res;
    try {
      res = await this.#request('POST', POST_PATH, this.#payloads.get(job.local_id));
    } catch (e) {
      job.meta.post_in_flight = false;
      if (e instanceof NotSentSignal) {
        this.#set(job, JobState.POST_FAILED_NOT_SENT, 'not_sent');
        this.#log('warn', 'post_not_sent', job, { detail: e.message, safe_to_resend: true });
        throw new PostNotSent(e.message);
      }
      return this.#markUnknown(job, e.reason ?? 'connection_lost');
    }
    job.meta.post_in_flight = false;
    if (res.status >= 400 && res.status < 500) {
      this.#set(job, JobState.POST_REJECTED, `http_${res.status}`);
      this.#log('error', 'post_rejected', job, { http: res.status });
      throw new PostRejected(res.status, res.body);
    }
    if (res.status !== 202) return this.#markUnknown(job, res.status >= 500 ? 'http_5xx' : `unexpected_http_${res.status}`);
    let body;
    try {
      body = validatePostResponse(JSON.parse(res.body));
    } catch {
      return this.#markUnknown(job, 'malformed_post_response'); // server đã nhận nhưng ta không có scan_id
    }
    job.scan_id = body.scan_id;
    this.#set(job, JobState.PROCESSING);
    this.#log('info', 'post_accepted', job);
  }

  // ---------- khôi phục POST_UNKNOWN (bắt buộc có người xác nhận) ----------
  resolveUnknown(job, scanId, evidence = null) {
    if (job.state !== JobState.POST_UNKNOWN) throw new Error(`job đang ở ${job.state}, không phải POST_UNKNOWN`);
    job.scan_id = scanId;
    job.meta.recovery = 'OPERATOR_SCAN_ID';
    job.meta.recovery_evidence = evidence;
    this.#set(job, JobState.PROCESSING);
    this.#log('info', 'unknown_resolved_with_scan_id', job, { how: 'manual', evidence });
  }

  async resend(job, { confirmNotReceived = false, evidence = null } = {}) {
    if (job.state === JobState.POST_UNKNOWN && !confirmNotReceived) {
      throw new Error('POST_UNKNOWN: cần confirmNotReceived:true sau khi đã xác minh với nhóm 1.1');
    }
    if (![JobState.POST_UNKNOWN, JobState.POST_FAILED_NOT_SENT].includes(job.state)) throw new Error(`không thể resend khi job ở ${job.state}`);
    if (!this.#payloads.has(job.local_id)) throw new Error('payload không còn sau restart (không lưu source_code); xác minh rồi tạo job mới bằng submit()');
    job.meta.attempt_history.push({
      attempt_no: job.meta.attempt_no, state: job.state, error: job.error,
      recovery: job.state === JobState.POST_UNKNOWN ? 'OPERATOR_NOT_CREATED' : 'RESEND_AFTER_NOT_SENT',
    });
    job.meta.recovery = 'OPERATOR_NOT_CREATED';
    job.meta.recovery_evidence = evidence;
    this.#log('warn', 'resend_confirmed', job, { confirm_not_received: confirmNotReceived, evidence });
    this.#set(job, JobState.NEW);
    await this.#post(job);
    return job;
  }

  // ---------- GET polling ----------
  async wait(job) {
    if (job.state === JobState.DONE && this.#results.has(job.local_id)) return this.#results.get(job.local_id);
    if (job.state === JobState.POST_UNKNOWN) throw new PostUnknown(job, job.error);
    if (job.state !== JobState.PROCESSING && job.state !== JobState.DONE) throw new Error(`không thể wait khi job ở ${job.state}`);
    const path = `${POST_PATH}/${job.scan_id}`;
    if (job.meta.poll_deadline_at === null) {
      job.meta.poll_deadline_at = this._now() + this.pollDeadlineMs; // hạn tuyệt đối, giữ nguyên qua restart
      this.#persist();
    } else {
      this.#log('info', 'poll_resumed', job, { poll_deadline_at: job.meta.poll_deadline_at, poll_error_count: job.meta.poll_error_count });
    }
    let failures = job.meta.poll_error_count;
    let throttles = 0;
    for (;;) {
      let transient = null;
      let kind = 'transport';
      let res = null;
      let throttled = false;
      let sleepMs = this.pollIntervalMs;
      try {
        res = await this.#request('GET', path);
      } catch (e) {
        transient = e instanceof NotSentSignal ? 'not_sent' : e.reason;
        if (transient === 'timeout') kind = 'timeout';
      }
      if (res) {
        if (res.status === 404) {
          this.#set(job, JobState.FAILED, 'scan_not_found');
          throw new ScanNotFound(job.scan_id);
        }
        if (res.status === 401 || res.status === 403) {
          this.#set(job, JobState.FAILED, `auth_error_http_${res.status}`);
          this.#log('error', 'auth_error', job, { http: res.status });
          throw new AuthError(res.status);
        }
        if (res.status === 429 || res.status === 503) {
          throttled = true;
          throttles += 1;
          if (throttles > this.maxThrottleRetries) {
            this.#set(job, JobState.FAILED, 'throttle_retries_exhausted');
            this.#log('error', 'throttle_retries_exhausted', job, { throttles: throttles - 1 });
            throw new ScanTransportError('throttle_retries_exhausted');
          }
          const retryAfterMs = parseRetryAfterMs(res.headers?.['retry-after']);
          const backoff = Math.min(this.backoffBaseMs * 2 ** (throttles - 1), this.backoffMaxMs);
          sleepMs = Math.max(backoff, retryAfterMs ?? 0);
          if (sleepMs > job.meta.poll_deadline_at - this._now()) {
            this.#set(job, JobState.TIMEOUT, 'retry_after_exceeds_budget');
            this.#log('error', 'retry_after_exceeds_budget', job, { wait_ms: sleepMs });
            throw new ScanTimeout('retry_after_exceeds_budget');
          }
          this.#log('warn', 'get_throttled', job, { http: res.status, wait_ms: sleepMs, throttles });
        } else if (res.status >= 500) transient = `http_${res.status}`;
        else if (res.status !== 200) {
          this.#set(job, JobState.FAILED, `unexpected_http_${res.status}`);
          throw new ScanTransportError(`HTTP ${res.status}`);
        }
      }
      if (!throttled) throttles = 0;
      if (throttled) {
        // chờ Retry-After/backoff rồi hỏi lại; không tính vào bộ đếm lỗi liên tiếp
      } else if (transient) {
        failures += 1;
        job.meta.poll_error_count = failures;
        this.#persist();
        this.#log('warn', 'get_transient_error', job, { reason: transient, failures });
        if (failures > this.maxGetRetries) {
          if (kind === 'timeout') {
            this.#set(job, JobState.TIMEOUT, 'request_timeout');
            throw new ScanTimeout('request_timeout');
          }
          this.#set(job, JobState.FAILED, transient);
          throw new ScanTransportError(transient);
        }
      } else {
        failures = 0;
        if (job.meta.poll_error_count) {
          job.meta.poll_error_count = 0;
          this.#persist();
        }
        let body;
        try {
          body = validateScanResponse(JSON.parse(res.body), job.scan_id, job.submission_ids, job.owners);
        } catch (e) {
          const err = e instanceof MalformedResponse ? e : new MalformedResponse(`GET không phải JSON: ${e.message}`);
          this.#set(job, JobState.FAILED, `malformed_get_response: ${err.message}`);
          this.#log('error', 'malformed_get_response', job, { detail: err.message, code: err.code });
          throw err;
        }
        if (body.status === 'failed') {
          this.#set(job, JobState.FAILED, 'remote_failed');
          this.#log('error', 'remote_failed', job);
          throw new RemoteFailed(`scan ${job.scan_id} failed`);
        }
        if (body.status === 'done') {
          const results = Object.fromEntries(body.results.map((r) => [r.submission_id, r]));
          this.#results.set(job.local_id, results);
          if (job.state !== JobState.DONE) this.#set(job, JobState.DONE);
          this.#log('info', 'scan_done', job, { count: Object.keys(results).length });
          return results;
        }
      }
      await this._sleep(sleepMs);
      if (this._now() > job.meta.poll_deadline_at) {
        this.#set(job, JobState.TIMEOUT, 'deadline_exceeded');
        this.#log('error', 'scan_deadline_exceeded', job, { deadline_ms: this.pollDeadlineMs });
        throw new ScanTimeout('deadline_exceeded');
      }
    }
  }
}
