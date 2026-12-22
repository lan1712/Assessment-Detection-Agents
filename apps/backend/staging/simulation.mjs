// The staging simulator only compares strings. It never evaluates user code.
import { samples, statement } from '../../../contracts/staging-samples.mjs'
import { hash, check, id, now, fields } from './core.mjs'
const normalize = (source) => source.replaceAll('\r\n', '\n').trim()
export function variant(problem, language, source) {
  if (![statement, 'Add two numbers.'].includes(problem)) return -1
  return samples[language].indexOf(normalize(source))
}
// Only the frozen synthetic fixtures have a known calculation line.
function matchedCalculation(row, language) {
  if (variant(row.statement, language, row.source_code) < 0) return []
  const lines = row.source_code.replaceAll('\r\n', '\n').split('\n')
  const index = lines.findIndex(line => /print\(|std::cout/.test(line))
  return index < 0 ? [] : [{ from_line: index + 1, to_line: index + 1 }]
}
export async function runSample(ctx, d) {
  const { q, one, save, body: b } = ctx
  fields(b, b.mode === 'RUN_CODE' ? 'language source_code mode input' : 'language source_code mode')
  check(['RUN_CODE', 'RUN_TEST'].includes(b.mode))
  check(variant(d.statement, b.language, b.source_code) >= 0, 'SYNTHETIC_SAMPLE_REQUIRED', 422)
  let output = null,
    count = null
  if (b.mode === 'RUN_CODE') {
    check(
      typeof b.input === 'string' &&
        b.input.length <= 64 &&
        /^-?\d{1,4}\s+-?\d{1,4}$/.test(b.input.trim()),
    )
    const [x, y] = b.input.trim().split(/\s+/).map(Number)
    check(Math.abs(x) <= 1000 && Math.abs(y) <= 1000)
    output = String(x + y) + '\n'
  } else
    count = (
      await one(
        "SELECT count(*) n FROM tests WHERE revision_id=? AND selected=1 AND visibility='PUBLIC'",
        d.revision_id,
      )
    ).n
  const rid = id()
  return save(
    [
      q(
        `INSERT INTO runs SELECT ?,id,?,revision_id,?,?,NULL,?,?,'DONE',?,?,? FROM deliveries
 WHERE id=? AND status='OPEN' AND deadline_at>unixepoch()`,
        rid,
        ctx.user.id,
        b.language,
        b.mode,
        b.input ?? null,
        now() + 900,
        output,
        count,
        count,
        d.id,
      ),
    ],
    { run_id: rid },
    202,
    rid,
  )
}
export async function processBatch(ctx, batch) {
  const { q, all, db } = ctx
  const rows = await all(
    `SELECT f.*,s.source_code,r.statement FROM frozen f JOIN submissions s ON f.submission_id=s.id
 JOIN revisions r ON r.id=s.revision_id WHERE batch_id=? ORDER BY f.submission_id`,
    batch.id,
  )
  const ops = []
  for (const lang of ['cpp', 'python']) {
    const group = rows.filter((r) => r.language === lang)
    if (!group.length) continue
    const solo = group.length === 1
    const evidenceBySubmission = new Map()
    const duplicates = new Set()
    for (const a of group)
      if (group.some((b) => b !== a && normalize(a.source_code) === normalize(b.source_code)))
        duplicates.add(a.submission_id)
    if (!solo) {
      ops.push(
        q("UPDATE scans SET availability='AVAILABLE' WHERE batch_id=? AND language=?", batch.id, lang),
      )
      for (const [i, a] of group.entries())
        for (const b of group.slice(i + 1)) {
          const percent = normalize(a.source_code) === normalize(b.source_code) ? 10000 : 6500
          const left = matchedCalculation(a, lang)
          const right = matchedCalculation(b, lang)
          if (left.length && right.length) {
            evidenceBySubmission.set(a.submission_id, left)
            evidenceBySubmission.set(b.submission_id, right)
          }
          ops.push(
            q(
              'INSERT INTO pairs VALUES(?,?,?,?,?,?,?)',
              batch.id,
              lang,
              a.submission_id,
              b.submission_id,
              percent,
              JSON.stringify(right.length ? left : []),
              JSON.stringify(left.length ? right : []),
            ),
          )
        }
      ops.push(
        q(
          `INSERT INTO jobs(id,job_key,generation,stage,batch_id,language,state,available_at,attempts,max_attempts,provider,result_hash)
      VALUES(?,?,1,'SIMILARITY',?,?,'SUCCEEDED',unixepoch(),1,1,'MOCK',?)`,
          id(),
          'SIMILARITY:' + batch.id + ':' + lang,
          batch.id,
          lang,
          await hash(JSON.stringify(group.map((r) => r.submission_id))),
        ),
      )
    }
    for (const r of group) {
      const sid = r.submission_id,
        i = variant(r.statement, lang, r.source_code)
      const risk = solo ? null : duplicates.has(sid) ? 'high' : ['low', 'medium', 'high'][i]
      const pass = i >= 0 && (await hash(r.source_code)) === r.source_sha256
      const stages = pass
        ? ['JUDGE', 'STATIC', 'ASSESS', ...(risk === 'high' ? ['VIVA'] : [])]
        : ['JUDGE']
      const ranges = evidenceBySubmission.get(sid) ?? []
      const missingViva = risk === 'high' && !ranges.length
      for (const stage of stages) {
        const ok = pass && !(stage === 'VIVA' && missingViva)
        const evidence = JSON.stringify({
          stage,
          source: r.source_sha256,
          batch: batch.id,
          simulation: true,
        })
        ops.push(
          q(
            `INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,attempts,max_attempts,provider,result_hash,error_code,evidence_json)
        VALUES(?,?,1,?,?,?,unixepoch(),1,1,'MOCK',?,?,?)`,
            id(),
            stage + ':' + sid,
            stage,
            sid,
            ok ? 'SUCCEEDED' : 'BLOCKED',
            ok ? await hash(evidence) : null,
            ok ? null : pass ? 'INVALID_EVIDENCE' : 'SYNTHETIC_SAMPLE_REQUIRED',
            evidence,
          ),
        )
      }
      if (!pass || missingViva) continue
      ops.push(
        q(
          "INSERT INTO evaluations VALUES(?,0,1000,?,?,'[]',?,1,0)",
          sid,
          risk,
          'MOCK · Mẫu cộng hai số. Điểm mô phỏng, chưa chạy mã.',
          await hash(batch.snapshot_hash + sid),
        ),
      )
      if (risk === 'high') {
        for (const [j, [question, answer]] of [
          [`Dòng ${ranges[0].from_line} xuất giá trị nào?`, 'Tổng của hai số nguyên đã đọc.'],
          [`Nếu nhập -3 và 5, dòng ${ranges[0].from_line} in gì? Giải thích.`, 'In 2 vì -3 + 5 = 2.'],
        ].entries())
          ops.push(q('INSERT INTO viva VALUES(?,?,?,?,?)', sid, j + 1, question, answer, JSON.stringify(ranges)))
      }
    }
  }
  // Unique job keys and the atomic batch fence overlapping scheduled calls.
  if (ops.length) await db.batch(ops)
}
