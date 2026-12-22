// Adapter AI Harness (HTTP nội bộ, hợp đồng RC2). Chỉ là lớp truyền tải + kiểm identity:
// dựng snapshot/evidence (T6) và quyết định retry thuộc Worker, không làm ở đây.
import { randomUUID } from 'node:crypto';
import {
  ContractViolation, InternalHttpClient, ServiceError, UUID_RE, canonicalJson, isObj, toServiceError,
  type ClientOptions,
} from '../shared/internal-http.js';

const REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;

export interface AiReadiness { httpStatus: 200 | 503; status: 'ready' | 'not_ready'; deployment_epoch: string; service_instance_id: string }
export interface AssessRequest {
  request_id?: string;
  binding: Record<string, unknown>;
  budget_reservation: { reservation_id: string; [k: string]: unknown };
  [k: string]: unknown;
}
export interface AssessResult { data: Record<string, unknown>; requestId: string }

export class AiHarnessAdapter {
  readonly #http: InternalHttpClient;
  constructor(opts: ClientOptions) { this.#http = new InternalHttpClient(opts); }

  async live(): Promise<number> { return (await this.#http.request('GET', '/health/live')).status; }

  /** ready 200 = đủ điều kiện nhận assessment; 503 = chưa (đúng schema ai_readiness). Khác Judge Mock: chính sách readiness cần TV1/TV3 thống nhất. */
  async ready(): Promise<AiReadiness> {
    const r = await this.#http.request('GET', '/health/ready');
    const j = r.json;
    if ((r.status !== 200 && r.status !== 503) || !isObj(j) || (j.status !== 'ready' && j.status !== 'not_ready')
      || typeof j.deployment_epoch !== 'string' || !UUID_RE.test(j.deployment_epoch)
      || typeof j.service_instance_id !== 'string' || !UUID_RE.test(j.service_instance_id)
      || (r.status === 200) !== (j.status === 'ready')) {
      throw new ContractViolation('Phản hồi /health/ready không đúng ai_readiness hoặc lệch mã HTTP', 'READINESS_INVALID');
    }
    return { httpStatus: r.status, status: j.status, deployment_epoch: j.deployment_epoch, service_instance_id: j.service_instance_id };
  }

  async assess(request: AssessRequest): Promise<AssessResult> {
    const requestId = request.request_id ?? randomUUID();
    if (!REQUEST_ID_RE.test(requestId)) throw new ContractViolation('request_id không hợp lệ cho X-Request-ID', 'REQUEST_ID_INVALID');
    const res = await this.#http.request('POST', '/internal/v1/assess', { body: { ...request, request_id: requestId }, headers: { 'X-Request-ID': requestId } });
    if (res.headers.get('x-request-id') !== requestId) throw new ContractViolation('X-Request-ID phản hồi khác request', 'REQUEST_ID_MISMATCH');
    if (res.status !== 200) {
      const err = toServiceError(res); // 401/409/413/422/503/504 theo RC2; 409 RESERVATION_REPLAY không được gửi lại với cùng reservation
      if (err.requestId !== null && err.requestId !== requestId) throw new ContractViolation('request_id trong lỗi khác request', 'REQUEST_ID_MISMATCH');
      throw err;
    }
    const j = res.json;
    if (!isObj(j) || j.success !== true || !isObj(j.data)) throw new ContractViolation('200 nhưng không đúng envelope {success:true,data}', 'RESPONSE_ENVELOPE_INVALID');
    const d = j.data;
    if (!isObj(d.binding) || canonicalJson(d.binding) !== canonicalJson(request.binding)) throw new ContractViolation('binding phản hồi khác request', 'BINDING_MISMATCH');
    if (d.reservation_id !== request.budget_reservation.reservation_id) throw new ContractViolation('reservation_id phản hồi khác request', 'RESERVATION_MISMATCH');
    if (!isObj(d.validation) || d.validation.status !== 'PASSED') throw new ContractViolation('validation chưa PASSED: không dùng làm bằng chứng', 'VALIDATION_NOT_PASSED');
    return { data: d, requestId };
  }
}

export { ServiceError };
