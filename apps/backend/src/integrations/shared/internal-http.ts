// HTTP client dùng chung cho Judge/Static và AI Harness (nội bộ, chỉ loopback khi chạy local).
// Không thêm package: dùng fetch có sẵn của Node. Không log source_code, payload hay key.
import { createHash } from 'node:crypto';

export const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const MAX_RESPONSE_BYTES = 1024 * 1024;

export class AdapterError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = new.target.name;
  }
}
/** Job không đủ điều kiện gửi (fail-closed, KHÔNG gọi mạng). */
export class DispatchRejected extends AdapterError {}
/** Chưa kết nối được: chắc chắn chưa gửi byte nào. */
export class TransportNotSent extends AdapterError {}
/** Đã gửi nhưng không nhận được phản hồi hợp lệ (timeout/đứt kết nối): kết quả phía server chưa rõ. */
export class TransportUnknown extends AdapterError {}
/** Phản hồi sai cấu trúc hoặc sai identity: KHÔNG được chấp nhận làm bằng chứng. */
export class ContractViolation extends AdapterError {}
/** Phản hồi lỗi có cấu trúc từ service (Error schema). */
export class ServiceError extends AdapterError {
  constructor(readonly status: number, code: string, readonly retryable: boolean, readonly requestId: string | null) {
    super(`HTTP ${status} ${code}`, code);
  }
}

export interface ClientOptions {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  allowNonLocal?: boolean;
}
export interface RawResponse { status: number; headers: Headers; json: unknown }

export class InternalHttpClient {
  readonly #base: URL;
  readonly #key: string;
  readonly #timeoutMs: number;

  constructor(opts: ClientOptions) {
    this.#base = new URL(opts.baseUrl);
    if (!opts.allowNonLocal && !LOOPBACK_HOSTS.has(this.#base.hostname)) {
      throw new DispatchRejected(`Chặn host ${this.#base.hostname}: adapter local chỉ gọi loopback`, 'NON_LOOPBACK_BLOCKED');
    }
    if (!opts.apiKey) throw new DispatchRejected('Thiếu API key nội bộ', 'API_KEY_MISSING');
    this.#key = opts.apiKey;
    this.#timeoutMs = opts.timeoutMs ?? 10_000;
  }

  async request(method: 'GET' | 'POST', path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}): Promise<RawResponse> {
    const url = new URL(path, this.#base);
    const headers: Record<string, string> = { 'X-Internal-API-Key': this.#key, Accept: 'application/json', ...opts.headers };
    let body: string | undefined;
    if (opts.body !== undefined) {
      body = JSON.stringify(opts.body);
      headers['Content-Type'] = 'application/json';
    }
    let res: Response;
    try {
      res = await fetch(url, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(this.#timeoutMs) });
    } catch (e) {
      const cause = (e as { cause?: { code?: string } }).cause?.code;
      // ECONNREFUSED: chưa kết nối => chưa gửi. Còn lại (timeout/reset) => đã có thể gửi, kết quả chưa rõ.
      if (cause === 'ECONNREFUSED') throw new TransportNotSent(`Không kết nối được ${url.host}`, 'NOT_SENT');
      throw new TransportUnknown(`Không nhận được phản hồi từ ${url.host} (${(e as Error).name})`, 'RESPONSE_UNKNOWN');
    }
    const text = await res.text().catch(() => { throw new TransportUnknown('Đứt kết nối khi đọc phản hồi', 'RESPONSE_UNKNOWN'); });
    if (Buffer.byteLength(text) > MAX_RESPONSE_BYTES) throw new ContractViolation('Phản hồi vượt giới hạn 1 MiB', 'RESPONSE_TOO_LARGE');
    let json: unknown = null;
    if (text.length > 0) {
      try { json = JSON.parse(text); } catch { throw new ContractViolation('Phản hồi không phải JSON', 'RESPONSE_NOT_JSON'); }
    }
    return { status: res.status, headers: res.headers, json };
  }
}

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Đọc Error schema RC1 ({success:false, error:{code,message,retryable}, request_id}); nếu sai dạng là ContractViolation. */
export function toServiceError(res: RawResponse): ServiceError {
  const j = res.json;
  if (!isObj(j) || j.success !== false || !isObj(j.error) || typeof j.error.code !== 'string' || typeof j.error.retryable !== 'boolean') {
    throw new ContractViolation(`HTTP ${res.status} không đúng Error schema`, 'ERROR_BODY_INVALID');
  }
  const requestId = typeof j.request_id === 'string' ? j.request_id : typeof j.error.request_id === 'string' ? j.error.request_id : null;
  return new ServiceError(res.status, j.error.code, j.error.retryable, requestId);
}

/** Canonical JSON của RC2 (khóa ASCII sắp xếp, chuỗi, số nguyên an toàn) — cùng thuật toán mock_worker.mjs / runtime.digest(). */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (isObj(value)) return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
  if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new ContractViolation('Chỉ hỗ trợ số nguyên an toàn trong canonical JSON', 'CANONICAL_NUMBER');
  return JSON.stringify(value);
}
export const sha256Hex = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
export const digest = (value: unknown): string => sha256Hex(canonicalJson(value));
