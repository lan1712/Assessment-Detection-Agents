// Adapter Judge/Static (HTTP nội bộ, hợp đồng RC1). Chỉ dựng request, gửi, và kiểm identity phản hồi; không chạy mã nộp.
import {
  ContractViolation, InternalHttpClient, ServiceError, isObj, toServiceError,
  type ClientOptions,
} from '../shared/internal-http.js';
import { dispatchIdentity, type JobRow, type DispatchIdentity } from '../shared/job-dispatch.js';

export type Language = 'cpp' | 'python';
export interface TestCase { test_case_id: string; input: string; expected_output: string; weight: string }

export interface JudgeInput {
  source_sha256: string;
  language: Language;
  source_code: string;
  test_set_hash: string;
  resource_profile: string;
  test_cases: TestCase[];
}
export interface StaticInput { source_sha256: string; language: Language; source_code: string }

const SCHEMA_VERSION = '1.1';
const JUDGE_ECHO = ['job_id', 'generation', 'fencing_token', 'submission_id', 'source_sha256', 'test_set_hash', 'resource_profile', 'deployment_epoch'] as const;
const STATIC_ECHO = ['job_id', 'generation', 'fencing_token', 'submission_id', 'source_sha256', 'deployment_epoch'] as const;

export interface JudgeResult { data: Record<string, unknown>; requestSent: Record<string, unknown> }

export class JudgeAdapter {
  readonly #http: InternalHttpClient;
  constructor(opts: ClientOptions) { this.#http = new InternalHttpClient(opts); }

  async live(): Promise<number> { return (await this.#http.request('GET', '/health/live')).status; }
  /** Readiness của Judge Mock local (200 khi đủ điều kiện nhận job, 503 khi chưa). */
  async ready(): Promise<{ status: number; body: unknown }> {
    const r = await this.#http.request('GET', '/health/ready');
    return { status: r.status, body: r.json };
  }

/* async judge(job: JobRow, input: JudgeInput): Promise<JudgeResult> {
    const id = dispatchIdentity(job, 'JUDGE');
    const request = { schema_version: SCHEMA_VERSION, ...id, ...input };
    const data = await this.#call('/internal/v1/judge', request, JUDGE_ECHO, id);
    this.#checkJudgeTests(request.test_cases, data);
    return { data, requestSent: request };
  }

  async static(job: JobRow, input: StaticInput): Promise<JudgeResult> {
    const id = dispatchIdentity(job, 'STATIC');
    const request = { schema_version: SCHEMA_VERSION, ...id, ...input };
    const data = await this.#call('/internal/v1/static', request, STATIC_ECHO, id);
    return { data, requestSent: request };
  }
*/
async judge(job: JobRow, input: JudgeInput): Promise<JudgeResult> {
    const id = dispatchIdentity(job, 'JUDGE');
    const request = { ...input, ...id, schema_version: SCHEMA_VERSION };
    const data = await this.#call('/internal/v1/judge', request, JUDGE_ECHO, id);
    this.#checkJudgeTests(request.test_cases, data);
    return { data, requestSent: request };
  }

  async static(job: JobRow, input: StaticInput): Promise<JudgeResult> {
    const id = dispatchIdentity(job, 'STATIC');
    const request = { ...input, ...id, schema_version: SCHEMA_VERSION };
    const data = await this.#call('/internal/v1/static', request, STATIC_ECHO, id);
    return { data, requestSent: request };
  }
  
  async #call(path: string, request: Record<string, unknown>, echo: readonly string[], id: DispatchIdentity): Promise<Record<string, unknown>> {
    const res = await this.#http.request('POST', path, { body: request });
    if (res.status !== 200) throw toServiceError(res); // 400/401/413/422/500/503 theo RC1
    const j = res.json;
    if (!isObj(j) || j.success !== true || !isObj(j.data)) throw new ContractViolation('200 nhưng không đúng envelope {success:true,data}', 'RESPONSE_ENVELOPE_INVALID');
    for (const k of echo) {
      if (j.data[k] !== request[k]) throw new ContractViolation(`Identity không khớp ở trường ${k}`, 'IDENTITY_MISMATCH');
    }
    if (j.data.schema_version !== SCHEMA_VERSION) throw new ContractViolation('schema_version phản hồi khác 1.1', 'SCHEMA_VERSION_MISMATCH');
    void id;
    return j.data;
  }

  #checkJudgeTests(cases: TestCase[], data: Record<string, unknown>): void {
    const results = data.test_results;
    if (!Array.isArray(results) || results.length !== cases.length || data.total_tests !== cases.length) {
      throw new ContractViolation('Số test_results không khớp số test_cases', 'TEST_COUNT_MISMATCH');
    }
    results.forEach((r, i) => {
      if (!isObj(r) || r.test_case_id !== cases[i]?.test_case_id) throw new ContractViolation('test_case_id sai thứ tự hoặc sai ID', 'TEST_ORDER_MISMATCH');
    });
  }
}

export { ServiceError };
