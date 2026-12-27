import { cleanStatementHtml } from './statement-html.mjs'
import { generate } from './gemini105.mjs'
import { check, error, fields, found, hash, id, iso, json, now, text, date } from './core.mjs'
export const asDelivery = (d) => ({
  id: d.id,
  class_id: d.class_id,
  revision_id: d.revision_id,
  revision: d.revision,
  status: d.status,
  opens_at: iso(d.opens_at),
  deadline_at: iso(d.deadline_at),
  mode: d.mode,
})
async function students(ctx, codes) {
  check(Array.isArray(codes) && codes.length <= 40)
  const list = [...new Set(codes.map((c) => text(c, 40)))]
  if (!list.length) return []
  const ids = await ctx.all(
    "SELECT id FROM demo_users JOIN demo_slots USING(username) WHERE role='STUDENT' AND student_code IN (SELECT value FROM json_each(?))",
    JSON.stringify(list),
  )
  check(ids.length === list.length, 'UNKNOWN_STUDENT', 422)
  return ids.map((s) => s.id)
}
export async function classes(ctx) {
  const {
    q,
    all,
    one,
    save,
    user,
    body: b,
    op,
    parts: [, cid],
  } = ctx
  const prior = await ctx.replay()
  if (prior) return prior
  if (op === 'GET /classes')
    return json(
      await all('SELECT id,name FROM classes WHERE lecturer_id=? ORDER BY rowid DESC', user.id),
    )
  if (op === 'POST /classes') {
    fields(b, 'name')
    const c = { id: id(), name: text(b.name) }
    return save(
      [q('INSERT INTO classes(id,lecturer_id,name) VALUES(?,?,?)', c.id, user.id, c.name)],
      c,
      201,
      c.id,
    )
  }
  if (op === 'POST /classes/join') {
    fields(b, 'join_code')
    const h = await hash(text(b.join_code))
    const c = found(
      await one('SELECT id,name FROM classes WHERE join_hash=? AND join_until>unixepoch()', h),
    )
    return save(
      [
        q(
          'INSERT INTO members SELECT id,?,1 FROM classes WHERE id=? AND join_hash=? AND join_until>unixepoch() ON CONFLICT(class_id,student_id) DO UPDATE SET active=1',
          user.id,
          c.id,
          h,
        ),
      ],
      c,
      200,
      c.id,
    )
  }
  const c = found(await one('SELECT id,name FROM classes WHERE id=? AND lecturer_id=?', cid, user.id))
  if (op === 'PATCH /classes/:id') {
    fields(b, 'name')
    c.name = text(b.name)
    return save(
      [q('UPDATE classes SET name=?,revision=revision+1 WHERE id=?', c.name, cid)],
      c,
      200,
      cid,
    )
  }
  if (op === 'POST /classes/:id/join-code') {
    fields(b, '')
    const code = id().replaceAll('-', '')
    return save(
      [
        q(
          'UPDATE classes SET join_hash=?,join_until=unixepoch()+86400 WHERE id=?',
          await hash(code),
          cid,
        ),
      ],
      { join_code: code },
      200,
      cid,
    )
  }
  if (op === 'GET /classes/:id/members')
    return json(
      await all(
        'SELECT student_id,student_code,display_name FROM members JOIN demo_users ON id=student_id WHERE class_id=? AND active=1 ORDER BY student_code',
        cid,
      ),
    )
  if (op === 'POST /classes/:id/members') {
    fields(b, 'action student_codes')
    const ids = await students(ctx, b.student_codes)
    check(ids.length && ['ADD', 'REMOVE'].includes(b.action))
    return save(
      ids.map((s) =>
        q(
          'INSERT INTO members VALUES (?,?,?) ON CONFLICT(class_id,student_id) DO UPDATE SET active=excluded.active',
          cid,
          s,
          Number(b.action === 'ADD'),
        ),
      ),
      { affected: ids.length },
      200,
      cid,
    )
  }
  if (op === 'GET /classes/:id/deliveries')
    return json(
      (await all('SELECT * FROM deliveries WHERE class_id=? ORDER BY rowid DESC', cid)).map(asDelivery),
    )
  return found(null)
}
export async function deliver(ctx) {
  const { q, one, user, body: b, save } = ctx
  fields(b, 'class_id revision_id opens_at deadline_at student_codes mode')
  const prior = await ctx.replay()
  if (prior) return prior
  const ids = await students(ctx, b.student_codes ?? [])
  const c = found(
    await one('SELECT id FROM classes WHERE lecturer_id=? AND id=?', user.id, text(b.class_id)),
  )
  const rev = found(
    await one(
      'SELECT r.id,r.statement FROM revisions r JOIN assessments a ON a.id=r.assessment_id WHERE lecturer_id=? AND r.id=? AND approved_at IS NOT NULL',
      user.id,
      text(b.revision_id),
    ),
  )

  const opens = date(b.opens_at),
    deadline = date(b.deadline_at)
  check(opens < deadline && deadline > now() && ['AUTO', 'MANUAL'].includes(b.mode))
  const members = await ctx.all('SELECT student_id FROM members WHERE class_id=? AND active=1', c.id)
  const roster = new Map(members.map((s) => [s.student_id, 'CLASS']))
  for (const s of ids) roster.set(s, roster.has(s) ? 'BOTH' : 'DIRECT')
  check(roster.size > 0, 'NO_RECIPIENTS', 422)
  const d = {
    id: id(),
    class_id: c.id,
    revision_id: rev.id,
    revision: roster.size,
    status: opens > now() ? 'SCHEDULED' : 'OPEN',
    mode: b.mode,
    opens_at: opens,
    deadline_at: deadline,
  }
  const ops = [
    q(
      'INSERT INTO deliveries VALUES(?,?,?,?,?,?,?,0,NULL)',
      d.id,
      c.id,
      rev.id,
      opens,
      deadline,
      b.mode,
      d.status,
    ),
  ]
  for (const [s, origin] of roster) ops.push(q('INSERT INTO recipients VALUES(?,?,?)', d.id, s, origin))
  return save(ops, asDelivery(d), 201, d.id)
}

import { maximumStatement, statement as sumStatement } from '../../../contracts/staging-samples.mjs'
const examples = [
  // x, y, expected sum, expected maximum. Visibility is fixed for each case.
  [1, 2, 3, 2],
  [0, 0, 0, 0],
  [-10, 7, -3, 7],
  [1000, 1000, 2000, 1000],
  [-1000, 1000, 0, 1000],
  [21, 4, 25, 21],
  [-2, -4, -6, -2],
  [800, -350, 450, 800],
  [9, 0, 9, 9],
  [0, -1, -1, 0],
  [5, 6, 11, 6],
  [7, 8, 15, 8],
]
const isSum = (s) => [sumStatement, 'Add two numbers.'].includes(s)
const latest = 'NOT EXISTS(SELECT 1 FROM revisions WHERE assessment_id=? AND version>?)'
function verifyCase(statement, t) {
  const [x, y] = t.input.split(' ').map(Number)
  const index = examples.findIndex(([a, b]) => a === x && b === y)
  return (
    index >= 0 &&
    t.input === x + ' ' + y &&
    t.visibility === (index < 2 || index >= 10 ? 'PUBLIC' : 'HIDDEN') &&
    (isSum(statement) || statement === maximumStatement) &&
    t.expected_output === String(isSum(statement) ? x + y : Math.max(x, y))
  )
}
function manualCase(statement, data) {
  check(data && typeof data === 'object' && !Array.isArray(data))
  fields(data, 'input expected_output visibility')
  const { input, expected_output, visibility } = data
  check(['PUBLIC', 'HIDDEN'].includes(visibility))
  for (const value of [input, expected_output])
    check(typeof value === 'string' && value.trim() && value.length <= 4096 && !value.includes('\0'))

  // Only these staging statements have an independent answer check.
  if (!isSum(statement) && statement !== maximumStatement)
    return { input, expected_output, visibility, verified: false }

  const parts = input.trim().split(/\s+/)
  check(parts.length === 2 && parts.every(p => /^[+-]?\d+$/.test(p) && Math.abs(Number(p)) <= 1000),
    'INVALID_SAMPLE_INPUT', 422)
  const [x, y] = parts.map(Number)
  const answer = String(isSum(statement) ? x + y : Math.max(x, y))
  check(expected_output.trim() === answer, 'INCORRECT_OUTPUT', 422)
  const index = examples.findIndex(([a, b]) => a === x && b === y)
  check(visibility === 'HIDDEN' || index < 2 || index >= 10, 'RESERVED_INPUT', 422)
  return { input: x + ' ' + y, expected_output: answer, visibility, verified: true }
}

function verifiedTest(statement, row) {
  if (row.verified !== 1) return false
  if (row.origin === 'GEMINI') return Boolean(row.verified_by && row.verified_at)
  if (row.origin === 'MOCK') return verifyCase(statement, row)
  if (row.origin !== 'MANUAL') return false
  const { input, expected_output, visibility } = row
  const result = manualCase(statement, { input, expected_output, visibility })
  return result.verified && input === result.input && expected_output === result.expected_output
}

export function validatedDrafts(statement, rows, seen, count) {
  const result = []
  for (const row of rows) {
    if (!verifyCase(statement, row) || seen.has(row.input)) continue
    seen.add(row.input)
    result.push(row)
    if (result.length === count) break
  }
  return result
}
async function geminiDrafts(ctx, r) {
  const { gemini, body, q, all, save } = ctx
  check(gemini.config, 'GEMINI_NOT_CONFIGURED', 503)
  check(gemini.approval === (await hash(r.statement)), 'SYNTHETIC_CONFIRMATION_REQUIRED', 422)
  check(Number.isInteger(body.count) && body.count >= 1 && body.count <= 10)
  const items = await all('SELECT ordinal,input FROM tests WHERE revision_id=? ORDER BY ordinal', r.id)
  check(items.length < 10, 'LIMIT_REACHED', 409)
  const count = Math.min(body.count, 10 - items.length)
  const job = id()
  // Claim before sending. No automatic retries on ambiguous upstream outcomes.
  const claim = await q(
    `INSERT OR IGNORE INTO jobs(id,job_key,generation,stage,revision_id,state,available_at,attempts,max_attempts,provider,lease_owner,lease_until)
 SELECT ?,?,1,'TEST_GEN',?,'RUNNING',unixepoch(),1,1,'GEMINI',?,unixepoch()+60
 WHERE NOT EXISTS(SELECT 1 FROM jobs WHERE revision_id=? AND stage='TEST_GEN' AND state='RUNNING' AND lease_until>unixepoch()) AND ` +
      latest,
    job,
    'GEMINI:' + r.id + ':' + gemini.key,
    r.id,
    job,
    r.id,
    r.assessment_id,
    r.version,
  ).run()
  check(claim.meta.changes === 1, 'GENERATION_CONFLICT', 409)
  try {
    const candidates = await (gemini.generate ?? generate)(gemini.config, r.statement, count)
    const history = await all(
      "SELECT evidence_json FROM jobs WHERE revision_id=? AND stage='TEST_GEN' AND evidence_json IS NOT NULL",
      r.id,
    )
    const seen = new Set([
      ...items.map((t) => t.input),
      ...history.flatMap((j) => JSON.parse(j.evidence_json).inputs ?? []),
    ])
    const rows = candidates.filter((t) => {
      if (seen.has(t.input)) return false
      seen.add(t.input)
      return true
    })
    check(rows.length, 'NO_MORE_TESTS', 409)
    const start = items.at(-1)?.ordinal ?? 0
    const ops = rows.map((t, i) =>
      q(
        "INSERT INTO tests VALUES(?,?,?,?,?,?,'GEMINI',0,0)",
        id(),
        r.id,
        start + i + 1,
        t.visibility,
        t.input,
        t.expected_output,
      ),
    )
    ops.push(
      q(
        `UPDATE jobs SET state='SUCCEEDED',lease_until=NULL,lease_owner=NULL,result_hash=?,evidence_json=?
 WHERE id=? AND state='RUNNING' AND lease_until>unixepoch() AND ` + latest,
        await hash(JSON.stringify(rows)),
        JSON.stringify({ inputs: rows.map((t) => t.input) }),
        job,
        r.assessment_id,
        r.version,
      ),
    )
    return await save(ops, { task_id: job }, 202, r.id)
  } catch (e) {
    const code = e instanceof Response ? (await e.clone().json()).code : 'AI_OUTCOME_UNKNOWN'
    await q(
      "UPDATE jobs SET state='FAILED',lease_owner=NULL,lease_until=NULL,error_code=? WHERE id=? AND state='RUNNING'",
      ['FREE_TIER_UNVERIFIED', 'AI_RATE_LIMIT', 'INVALID_EVIDENCE'].includes(code)
        ? code
        : 'AI_OUTCOME_UNKNOWN',
      job,
    ).run()
    throw e
  }
}
const testRows = `SELECT t.*, coalesce(v.version,1) version, v.verified_by, v.verified_at,
 CASE WHEN v.verified_by IS NOT NULL THEN 'MANUAL' WHEN t.origin='MOCK' AND t.verified=1 THEN 'MOCK' END verification_method
 FROM tests t LEFT JOIN test_verifications v ON v.test_id=t.id`

async function writeGeminiTest(ctx, revision, testId, verify) {
  const {body, one, q, save, user} = ctx
  fields(body, verify ? 'version' : 'version input expected_output visibility')
  const current = found(await one(testRows + ' WHERE t.id=? AND t.revision_id=?', testId, revision.id))
  check(current.origin === 'GEMINI', 'INVALID_TEST_SET', 422)
  check(Number.isSafeInteger(body.version) && body.version === current.version, 'STALE_TEST', 409)
  const {input, expected_output, visibility} = verify ? current : body
  for (const value of [input, expected_output])
    check(typeof value === 'string' && value.length <= 2048 && !value.includes('\0'))
  check(['PUBLIC','HIDDEN'].includes(visibility))
  const verified_by = verify ? user.id : null
  const verified_at = verify ? new Date().toISOString() : null
  const version = current.version + 1
  const result = {id:testId, origin:'GEMINI', input, expected_output, visibility, version,
    verified:verify, verified_by, verified_at, verification_method:verify ? 'MANUAL' : null}
  const guard = q(`INSERT INTO test_verifications(test_id,version,verified_by,verified_at)
    SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM revisions WHERE id=? AND approved_at IS NULL) AND ` + latest +
    ` ON CONFLICT(test_id) DO UPDATE SET version=excluded.version, verified_by=excluded.verified_by,
      verified_at=excluded.verified_at WHERE test_verifications.version=?`,
    testId, version, verified_by, verified_at, revision.id, revision.assessment_id, revision.version, body.version)
  try {
    return await save([guard,q('UPDATE tests SET input=?,expected_output=?,visibility=?,verified=?,selected=0 WHERE id=? AND changes()=1',
      input,expected_output,visibility,Number(verify),testId)], {test:result}, 200, testId)
  } catch (err) {
    if (err instanceof Response && (await err.clone().json()).code === 'STALE_PREVIEW') {
      check(!await one('SELECT id FROM tests WHERE revision_id=? AND input=? AND id<>?',revision.id,input,testId),'DUPLICATE_INPUT',409)
      throw error('STALE_TEST',409)
    }
    throw err
  }
}

export async function revisions(ctx) {
  const {
    one,
    all,
    q,
    save,
    user,
    body: b,
    op,
    parts: [, rid, , tid],
  } = ctx
  const prior = await ctx.replay()
  if (prior) return prior
  const owned = ' FROM revisions r JOIN assessments a ON r.assessment_id=a.id WHERE a.lecturer_id=?'
  if (op === 'GET /revisions')
    return json(
      (
        await all(
          'SELECT assessment_id,r.id revision_id,title,version,approved_at IS NOT NULL approved' +
            owned +
            ' ORDER BY r.rowid DESC',
          user.id,
        )
      ).map((x) => ({ ...x, approved: !!x.approved })),
    )
  if (op === 'POST /revisions') {
    fields(b, 'title statement format languages rubric assessment_id')
    check(
      ['TEXT', 'HTML'].includes(b.format) &&
        Array.isArray(b.languages) &&
        b.languages.length >= 1 &&
        b.languages.length <= 2 &&
        Array.isArray(b.rubric) &&
        b.rubric.length > 0 &&
        b.rubric.length <= 12,
    )
    const a = b.assessment_id === undefined ? id() : text(b.assessment_id),
      r = id(),
      ops = []
    if (b.assessment_id)
      found(await one('SELECT id FROM assessments WHERE lecturer_id=? AND id=?', user.id, a))
    else ops.push(q('INSERT INTO assessments VALUES(?,?)', a, user.id))
    const statement = b.format === 'HTML' ? cleanStatementHtml(b.statement) : text(b.statement, 20000)

    ops.push(
      q(
        'INSERT INTO revisions SELECT ?,?,coalesce(max(version),0)+1,?,?,?,NULL FROM revisions WHERE assessment_id=?',
        r,
        a,
        text(b.title),
        statement,
        b.format,
        a,
      ),
    )
    const seen = new Set()
    for (const l of b.languages) {
      check(l && typeof l === 'object')
      fields(l, 'language template editable_lines')
      check(
        ['cpp', 'python'].includes(l.language) &&
          !seen.has(l.language) &&
          typeof l.template === 'string' &&
          l.template.length <= 20000 &&
          Array.isArray(l.editable_lines),
      )
      seen.add(l.language)
      const template = l.template.replaceAll('\r\n', '\n')
      let end = 0
      for (const range of l.editable_lines) {
        check(
          range &&
            Number.isInteger(range.from_line) &&
            Number.isInteger(range.to_line) &&
            range.from_line > end &&
            range.to_line >= range.from_line &&
            range.to_line <= template.split('\n').length,
        )
        end = range.to_line
      }
      ops.push(
        q(
          'INSERT INTO languages VALUES(?,?,?,?,?)',
          r,
          l.language,
          l.language === 'cpp' ? 'cpp17' : 'python3',
          template,
          JSON.stringify(l.editable_lines),
        ),
      )
    }
    let total = 0
    for (const [i, x] of b.rubric.entries()) {
      check(x && typeof x === 'object')
      fields(x, 'key description max_score')
      const cents = Math.round(100 * x.max_score)
      check(typeof x.max_score === 'number' && cents > 0 && cents / 100 === x.max_score)
      total += cents
      ops.push(
        q(
          'INSERT INTO criteria VALUES(?,?,?,?,?)',
          r,
          text(x.key, 60),
          text(x.description, 500),
          cents,
          i + 1,
        ),
      )
    }
    check(total === 1000, 'INVALID_RUBRIC', 422)
    return save(ops, { revision_id: r, assessment_id: a }, 201, r)
  }
  const r = found(await one('SELECT r.*' + owned + ' AND r.id=?', user.id, rid))
  if (op === 'GET /revisions/:id') {
    const languages = await all(
      'SELECT language,template,editable_lines FROM languages WHERE revision_id=? ORDER BY language', rid,
    )
    const rubric = await all(
      'SELECT criterion_key AS key,description,max_cents / 100.0 AS max_score FROM criteria WHERE revision_id=? ORDER BY ordinal', rid,
    )
    return json({
      revision_id: r.id, assessment_id: r.assessment_id, version: r.version, approved: r.approved_at !== null,
      title: r.title, statement: r.statement, format: r.format,
      languages: languages.map(l => ({ ...l, editable_lines: JSON.parse(l.editable_lines) })),
      rubric,
    })
  }
  if (op === 'GET /revisions/:id/tests') {
    const tests = await all(
      testRows + ' WHERE t.revision_id=? AND (?=0 OR t.selected=1) ORDER BY t.ordinal',
      rid,
      Number(!!r.approved_at),
    )
    return json({ state: 'DONE', tests: tests.map((t) => ({ ...t, verified: !!t.verified })) })
  }
  check(!r.approved_at, 'IMMUTABLE', 409)
  check(await one('SELECT 1 WHERE ' + latest, r.assessment_id, r.version), 'STALE_PREVIEW', 409)
  if (op === 'PATCH /revisions/:id/tests/:id' || op === 'POST /revisions/:id/tests/:id/verify')
    return writeGeminiTest(ctx, r, tid, op.endsWith('/verify'))
  if (op === 'POST /revisions/:id/test-drafts') {
    if (Object.hasOwn(b, 'manual')) {
      fields(b, 'manual')
      check(!ctx.gemini)
      const t = manualCase(r.statement, b.manual)
      const existing = await all('SELECT input FROM tests WHERE revision_id=?', rid)
      check(existing.length < 10, 'LIMIT_REACHED', 409)
      check(!existing.some(row => row.input === t.input), 'DUPLICATE_TEST', 409)
      const testId = id()
      const insert = q(
        "INSERT INTO tests SELECT ?,?,COALESCE(MAX(ordinal),0)+1,?,?,?,'MANUAL',?,0 " +
        'FROM tests WHERE revision_id=? HAVING COUNT(*)<10 AND ' + latest,
        testId, rid, t.visibility, t.input, t.expected_output, Number(t.verified), rid, r.assessment_id, r.version,
      )
      return save([insert], { id: testId, verified: t.verified }, 201, rid)
    }
    fields(b, 'count')
    if (ctx.gemini) return geminiDrafts(ctx, r)
    check(isSum(r.statement) || r.statement === maximumStatement, 'SYNTHETIC_SAMPLE_REQUIRED', 422)
    check(Number.isInteger(b.count) && b.count >= 1 && b.count <= 10)
    const items = await all('SELECT ordinal,input,visibility FROM tests WHERE revision_id=? ORDER BY ordinal', rid)
    const start = items.at(-1)?.ordinal ?? 0
    // Remember generated inputs across deletions, scoped to this revision only.
    const history = await all(
      "SELECT evidence_json FROM jobs WHERE revision_id=? AND stage='TEST_GEN' AND provider='MOCK' AND evidence_json IS NOT NULL",
      rid,
    )
    const seen = new Set([
      ...items.map((t) => t.input),
      ...history.flatMap((j) => JSON.parse(j.evidence_json).inputs ?? []),
    ])
    const candidates = examples.map(([x, y, sum, max], i) => ({
      input: x + ' ' + y,
      expected_output: String(isSum(r.statement) ? sum : max),
      visibility: i < 2 || i >= 10 ? 'PUBLIC' : 'HIDDEN',
    }))
    if (!items.some((t) => t.visibility === 'PUBLIC')) {
      const idx = candidates.findIndex((t) => t.visibility === 'PUBLIC' && !seen.has(t.input))
      if (idx >= 0) candidates.unshift(...candidates.splice(idx, 1))
    }
    check(items.length < 10, 'LIMIT_REACHED', 409)
    const pairs = validatedDrafts(r.statement, candidates, seen, Math.min(10 - items.length, b.count))
    check(pairs.length, 'NO_MORE_TESTS', 409)
    const job = id()
    const ops = pairs.map((t, i) =>
      q(
        "INSERT INTO tests VALUES(?,?,?,?,?,?,'MOCK',1,0)",
        id(),
        rid,
        start + i + 1,
        t.visibility,
        t.input,
        t.expected_output,
      ),
    )
    ops.push(
      q(
        "INSERT INTO jobs(id,job_key,generation,stage,revision_id,state,available_at,attempts,max_attempts,provider,result_hash,evidence_json) SELECT ?,?,1,'TEST_GEN',?,'SUCCEEDED',unixepoch(),1,1,'MOCK',?,? WHERE " +
          latest,
        job,
        'TEST_GEN:' + job,
        rid,
        await hash(JSON.stringify(pairs)),
        JSON.stringify({ inputs: pairs.map((t) => t.input) }),
        r.assessment_id,
        r.version,
      ),
    )
    return save(ops, { task_id: job }, 202, rid)
  }
  if (op === 'DELETE /revisions/:id/tests/:id') {
    return save(
      [q('DELETE FROM tests WHERE revision_id=? AND id=?', rid, tid)],
      { removed: true },
      200,
      rid,
    )
  }
  if (op === 'POST /revisions/:id/approve') {
    fields(b, 'test_ids')
    check(Array.isArray(b.test_ids) && b.test_ids.length > 0 && b.test_ids.length <= 10)
    const ids = JSON.stringify(b.test_ids)
    const chosen = await all(
      testRows + ' WHERE t.revision_id=? AND t.id IN(SELECT value FROM json_each(?))',
      rid,
      ids,
    )
    check(
      chosen.length === b.test_ids.length &&
        chosen.some((t) => t.visibility === 'PUBLIC') &&
        chosen.every((t) => verifiedTest(r.statement, t)),
      'INVALID_TEST_SET',
      422,
    )
    return save(
      [
        q(
          'UPDATE tests SET selected=1 WHERE revision_id=? AND verified=1 AND id IN (SELECT value FROM json_each(?))',
          rid,
          ids,
        ),
        q(
          'UPDATE revisions SET approved_at=unixepoch() WHERE id=? AND approved_at IS NULL AND (SELECT count(*) FROM tests WHERE revision_id=? AND selected=1)=? AND ' +
            latest,
          rid,
          rid,
          b.test_ids.length,
          r.assessment_id,
          r.version,
        ),
      ],
      { revision_id: rid },
      200,
      rid,
    )
  }
  return found(null)
}
