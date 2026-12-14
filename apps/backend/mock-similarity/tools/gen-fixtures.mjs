// Sinh fixture bàn giao cho TV3/TV5 từ chính mock + adapter (tất định: đồng hồ giả bắt đầu 2026-12-10T00:00:00Z).
//   node tools/gen-fixtures.mjs [--out fixtures] [--check]     (--check: không ghi, chỉ so với thư mục đích; exit 1 nếu lệch)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MockSimilarityServer } from '../mock-similarity-server.mjs';
import { SimilarityAdapter, PostUnknown, toAttemptRow } from '../similarity-adapter.mjs';
import { POST_PATH } from '../similarity-contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const check = argv.includes('--check');
const out = path.resolve(ROOT, argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : 'fixtures');
const SUBS = [
  { submission_id: 'sub_001', student_id: 'SV01', source_code: 'def solve():\n    return 1\n' },
  { submission_id: 'sub_014', student_id: 'SV14', source_code: 'def solve():\n    return 1\n' },
];
const BODY = { assignment_id: 'asg_01', language: 'python', template_code: 'def solve():\n    pass', submissions: SUBS };
const REPORT_BASE = 'http://localhost:8099';
const ctx = { attemptId: 'attempt_001', scanBatchId: 'batch_001', providerEndpointId: 'similarity-mock-endpoint' };

const clock = () => {
  let t = Date.UTC(2026, 11, 10);
  return { sleep: async (ms) => { t += ms; }, now: () => t };
};
const call = async (srv, method, p, body) => {
  const r = await fetch(srv.baseUrl + p, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return r.json();
};
const files = {};

let srv = await new MockSimilarityServer({ reportBase: REPORT_BASE, pollsBeforeDone: 2 }).start();
files['sim_post_202'] = await call(srv, 'POST', POST_PATH, BODY);
files['sim_scan_processing'] = await call(srv, 'GET', `${POST_PATH}/scan_2026_001`);
await call(srv, 'GET', `${POST_PATH}/scan_2026_001`);
files['sim_scan_done'] = await call(srv, 'GET', `${POST_PATH}/scan_2026_001`);
await srv.stop();

srv = await new MockSimilarityServer({ reportBase: REPORT_BASE, pollsBeforeDone: 0, getMode: 'failed' }).start();
await call(srv, 'POST', POST_PATH, BODY);
files['sim_scan_failed'] = await call(srv, 'GET', `${POST_PATH}/scan_2026_001`); // GIẢ ĐỊNH: contract không nêu status failed
await srv.stop();

srv = await new MockSimilarityServer({ reportBase: REPORT_BASE, pollsBeforeDone: 2 }).start();
let c = clock();
let a = new SimilarityAdapter(srv.baseUrl, { sleep: c.sleep, now: c.now });
let job = await a.submit('asg_01', SUBS, { language: 'python', templateCode: BODY.template_code });
await a.wait(job);
files['sim_job_done'] = job.toJSON();
files['sim_attempt_done'] = toAttemptRow(job, ctx);
await srv.stop();

srv = await new MockSimilarityServer({ reportBase: REPORT_BASE, postMode: 'hang_after_store', hangMs: 1500 }).start();
c = clock();
a = new SimilarityAdapter(srv.baseUrl, { requestTimeoutMs: 300, sleep: c.sleep, now: c.now });
try {
  await a.submit('asg_01', SUBS, { language: 'python', templateCode: BODY.template_code });
} catch (e) {
  if (!(e instanceof PostUnknown)) throw e;
  job = e.job;
}
files['sim_job_post_unknown'] = job.toJSON();
files['sim_attempt_post_unknown'] = toAttemptRow(job, ctx);
await srv.stop();

let diff = 0;
fs.mkdirSync(out, { recursive: true });
for (const [name, obj] of Object.entries(files)) {
  const text = `${JSON.stringify(obj, null, 2)}\n`;
  const file = path.join(out, `${name}.json`);
  if (check) {
    const same = fs.existsSync(file) && JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8'))) === JSON.stringify(obj);
    console.log(`${same ? 'OK  ' : 'DIFF'} ${name}.json`);
    if (!same) diff += 1;
  } else {
    fs.writeFileSync(file, text, 'utf8');
    console.log(`wrote ${name}.json`);
  }
}
process.exit(diff ? 1 : 0);
