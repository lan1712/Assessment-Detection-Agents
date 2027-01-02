// The staging simulator only compares strings. It never evaluates user code.
import { samples, statement } from '../../../contracts/staging-samples.mjs'
import { hash, id } from './core.mjs'
import { vivaSample } from './gemini-viva-grade.mjs'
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
    const approved = row => vivaSample(ctx.judge?.viva?.samples, row.delivery_id, lang, row.source_sha256)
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
          const identical = normalize(a.source_code) === normalize(b.source_code)
          const percent = identical ? 10000 : 6500
          const sameApprovedSource = approved(a) && a.source_code === b.source_code
          const fullRange = sameApprovedSource
            ? [{ from_line: 1, to_line: a.source_code.replace(/\r?\n$/, '').split(/\r?\n/).length }]
            : null
          const left = fullRange ?? matchedCalculation(a, lang)
          const right = fullRange ?? matchedCalculation(b, lang)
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
    for (const row of group)
      ops.push(...await simulateSubmission(q, batch, row, solo, duplicates.has(row.submission_id), evidenceBySubmission.get(row.submission_id) ?? [], 1, 0, approved(row)))
  }
  // Unique job keys and the atomic batch fence overlapping scheduled calls.
  if (ops.length) await db.batch(ops)
}

async function simulateSubmission(q, batch, r, solo, duplicate, ranges, generation = 1, revision = 0, approved) {
  const ops = []
  const lang = r.language
  const sid = r.submission_id,
    i = variant(r.statement, lang, r.source_code)
  const risk = solo ? null : duplicate ? 'high' : (['low', 'medium', 'high'][i] ?? (approved ? 'medium' : undefined))
  const pass = (i >= 0 || approved) && (await hash(r.source_code)) === r.source_sha256
  if (generation > 1 && !pass) return []
  const stages = pass
    ? ['JUDGE', 'STATIC', 'ASSESS', ...(risk === 'high' ? ['VIVA'] : [])]
    : ['JUDGE']
  const missingViva = risk === 'high' && !ranges.length
  const geminiViva = !!approved && risk === 'high' && !missingViva
  for (const stage of stages) {
    if (stage === 'VIVA' && geminiViva) {
      ops.push(q(`INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,max_attempts,provider)
        VALUES(?,?,?,'VIVA',?,'QUEUED',unixepoch(),1,'GEMINI')`,id(),'VIVA:'+sid,generation,sid))
      continue
    }
    const ok = pass && !(stage === 'VIVA' && missingViva)
    const evidence = JSON.stringify({
      stage,
      source: r.source_sha256,
      batch: batch.id,
      simulation: true,
      ...(generation > 1 && { generation }),
    })
    ops.push(
      q(
        `INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,attempts,max_attempts,provider,result_hash,error_code,evidence_json)
    VALUES(?,?,?,?,?,?,unixepoch(),1,1,'MOCK',?,?,?)`,
        id(),
        stage + ':' + sid,
        generation,
        stage,
        sid,
        ok ? 'SUCCEEDED' : 'BLOCKED',
        ok ? await hash(evidence) : null,
        ok ? null : pass ? 'INVALID_EVIDENCE' : 'SYNTHETIC_SAMPLE_REQUIRED',
        evidence,
      ),
    )
  }
  if (!pass || missingViva) return generation > 1 ? [] : ops
  ops.push(
    q(
      `INSERT INTO evaluations
       (submission_id,revision,proposed_cents,risk,ai_feedback,breakdown_json,evidence_hash,ready,held)
       VALUES(?,?,1000,?,?,'[]',?,?,0)
       ON CONFLICT(submission_id) DO UPDATE SET revision=excluded.revision,proposed_cents=excluded.proposed_cents,
         risk=excluded.risk,ai_feedback=excluded.ai_feedback,breakdown_json=excluded.breakdown_json,
         evidence_hash=excluded.evidence_hash,ready=excluded.ready`,
      sid,
      revision,
      risk,
      approved ? 'MOCK · Điểm synthetic, chưa chạy mã qua Judge.' : 'MOCK · Mẫu cộng hai số. Điểm mô phỏng, chưa chạy mã.',
      await hash(batch.snapshot_hash + sid + (generation > 1 ? ':' + generation : '')),
      +!geminiViva,
    ),
  )
  if (risk === 'high' && !geminiViva) {
    for (const [j, [question, answer]] of [
      [`Dòng ${ranges[0].from_line} xuất giá trị nào?`, 'Tổng của hai số nguyên đã đọc.'],
      [`Nếu nhập -3 và 5, dòng ${ranges[0].from_line} in gì? Giải thích.`, 'In 2 vì -3 + 5 = 2.'],
    ].entries())
      ops.push(q('INSERT INTO viva VALUES(?,?,?,?,?)', sid, j + 1, question, answer, JSON.stringify(ranges)))
  }
  return ops
}

export async function resimulateSubmission(ctx, sid, generation, revision) {
  const { q, one, all } = ctx
  const row = await one(
    `SELECT f.*,b.snapshot_hash,s.source_code,r.statement FROM frozen f JOIN batches b ON b.id=f.batch_id
      JOIN submissions s ON s.id=f.submission_id JOIN revisions r ON r.id=s.revision_id WHERE s.id=?`, sid,
  )
  if (!row) return []
  const peers = await all(
    `SELECT s.source_code,r.statement FROM frozen f JOIN submissions s ON s.id=f.submission_id
      JOIN revisions r ON r.id=s.revision_id WHERE f.batch_id=? AND f.language=? AND s.id<>?`,
    row.batch_id, row.language, sid,
  )
  const duplicate = peers.some(peer => normalize(peer.source_code) === normalize(row.source_code))
  const ranges = peers.some(peer => matchedCalculation(peer, row.language).length)
    ? matchedCalculation(row, row.language) : []
  return simulateSubmission(q, { id: row.batch_id, snapshot_hash: row.snapshot_hash }, row,
    peers.length === 0, duplicate, ranges, generation, revision)
}
