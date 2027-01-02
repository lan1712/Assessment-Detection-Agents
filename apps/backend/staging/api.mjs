import { vivaSample } from './gemini-viva-grade.mjs'
import {
  query,
  writeContext,
  check,
  error,
  input,
  found,
  json,
  fields,
  text,
  hash,
  id,
  date,
  now,
  iso,
} from './core.mjs'
import { startRun, readRun } from './native-run.mjs'
import { enqueueIdeRun, usesIdeQueue } from './ide-run-queue.mjs'
import { variant } from './simulation.mjs'
import { classes, revisions, deliver, asDelivery } from './teaching.mjs'
import { grade, board } from './grading.mjs'

const studentRoutes = new Set([
  'POST /classes/join',
  'GET /deliveries/me',
  'GET /deliveries/:id',
  'POST /deliveries/:id/runs',
  'GET /deliveries/:id/runs/:id',
  'POST /deliveries/:id/submissions',
  'GET /deliveries/:id/submissions/me',
  'GET /deliveries/:id/result/me',
])
export async function api(req, db, user, geminiConfig, judge) {
  try {
    const url = new URL(req.url),
      path = url.pathname.slice(7),
      parts = path.slice(1).split('/')
    const op = req.method + ' ' + path.replace(/\/[a-f0-9]{8}-[a-f0-9-]{27}(?=\/|$)/g, '/:id')
    const student = studentRoutes.has(op)
    check(user.role === (student ? 'STUDENT' : 'LECTURER'), 'FORBIDDEN', 403)
    const body = await input(req, op === 'POST /deliveries/:id/submissions')
    const ctx = { ...query(db), parts, op, user, body, url, judge }
    if (op === 'POST /revisions/:id/test-drafts' && req.headers.has('X-Gemini-Synthetic')) {
      ctx.gemini = {
        config: geminiConfig,
        approval: req.headers.get('X-Gemini-Synthetic'),
        key: req.headers.get('Idempotency-Key'),
      }
    }
    await writeContext(ctx, req, path, body)
    if (parts[0] === 'classes') return await classes(ctx)
    if (parts[0] === 'revisions') return await revisions(ctx)
    if (op === 'POST /deliveries') return await deliver(ctx)
    if (op === 'GET /deliveries/me') {
      const rows = await ctx.all(
        'SELECT d.* FROM deliveries d JOIN recipients r ON d.id=r.delivery_id WHERE r.student_id=? ORDER BY d.rowid DESC',
        user.id,
      )
      return json(rows.map(asDelivery))
    }
    check(parts[0] === 'deliveries' && parts[1], 'NOT_FOUND', 404)
    const d = found(
      await ctx.one(
        'SELECT d.*,c.name class_name,r.title,r.statement,r.format FROM deliveries d JOIN classes c ON d.class_id=c.id JOIN revisions r ON r.id=d.revision_id WHERE d.id=? AND ' +
          (student
            ? 'EXISTS(SELECT 1 FROM recipients WHERE delivery_id=d.id AND student_id=?)'
            : 'c.lecturer_id=?'),
        parts[1],
        user.id,
      ),
    )
    const replay = await ctx.replay()
    if (replay) return replay
    if (student) return await studentEndpoint(ctx, d)
    if (op === 'PATCH /deliveries/:id/schedule') {
      fields(body, 'revision deadline_at mode')
      const deadline = date(body.deadline_at)
      check(
        deadline > Math.max(now(), d.opens_at) &&
          ['AUTO', 'MANUAL'].includes(body.mode) &&
          Number.isInteger(body.revision),
      )
      return await ctx.save(
        [
          ctx.q(
            'UPDATE deliveries SET deadline_at=?,mode=?,revision=revision+1 WHERE id=? AND revision=?',
            deadline,
            body.mode,
            d.id,
            body.revision,
          ),
        ],
        asDelivery({ ...d, deadline_at: deadline, mode: body.mode, revision: d.revision + 1 }),
        200,
        d.id,
      )
    }
    if (op.endsWith('/grade-now') || op.endsWith('/grade-preview')) return await grade(ctx, d)
    return await board(ctx, d)
  } catch (e) {
    if (e instanceof Response) return e
    console.error('STAGING_V2_STORAGE_ERROR')
    return error('SERVICE_UNAVAILABLE', 503)
  }
}

async function studentEndpoint(ctx, d) {
  const { op, user, body: b, one, all, q, parts, save } = ctx
  if (op.endsWith('/result/me')) return board(ctx, d)
  check(d.opens_at <= now(), 'NOT_OPEN', 409)
  if (op === 'GET /deliveries/:id') {
    const langs = await all(
      'SELECT language,template,editable_lines FROM languages WHERE revision_id=?',
      d.revision_id,
    )
    const tests = await all(
      "SELECT input,expected_output FROM tests WHERE revision_id=? AND visibility='PUBLIC' AND selected=1 ORDER BY ordinal",
      d.revision_id,
    )
    return json({
      title: d.title,
      statement: d.statement,
      format: d.format,
      ...(usesIdeQueue(ctx.judge, d) && { ide_queue: true }),
      languages: langs.map((l) => ({ ...l, editable_lines: JSON.parse(l.editable_lines) })),
      public_tests: tests,
    })
  }
  if (op === 'GET /deliveries/:id/submissions/me') {
    const receipt = await one(
      'SELECT id submission_id,accepted_at,language FROM submissions WHERE delivery_id=? AND student_id=?',
      d.id, user.id,
    )
    check(receipt, 'NO_SUBMISSION', 404)
    return json({ ...receipt, accepted_at: iso(receipt.accepted_at) })
  }
  if (op === 'GET /deliveries/:id/runs/:id') {
    const run = found(
      await one(
        'SELECT *,unixepoch() AS checked_at FROM runs WHERE id=? AND delivery_id=? AND student_id=? AND expires_at>unixepoch()',
        parts[3],
        d.id,
        user.id,
      ),
    )
    if (run.ide_queued_at != null && (run.state === 'PROCESSING' || run.ide_released_at == null))
      ctx.judge?.ide?.kick?.()
    return readRun(ctx, run)
  }
  check(d.status === 'OPEN' && now() < d.deadline_at, 'WINDOW_CLOSED', 409)
  const source = b.source_code
  check(
    typeof source === 'string' &&
      source.trim() &&
      !source.includes('\0') &&
      new TextEncoder().encode(source).length <= 262144,
  )
  const lang = await one(
    'SELECT * FROM languages WHERE revision_id=? AND language=?',
    d.revision_id,
    text(b.language),
  )
  check(lang, 'LANGUAGE_MISMATCH', 422)
  if (lang.template) {
    const locked = lang.template.split('\n'),
      lines = source.replaceAll('\r\n', '\n').split('\n'),
      ranges = JSON.parse(lang.editable_lines)
    check(
      lines.length === locked.length &&
        locked.every(
          (s, i) => s === lines[i] || ranges.some((r) => i + 1 >= r.from_line && i + 1 <= r.to_line),
        ),
      'LOCKED_LINES',
      422,
    )
  }
  if (op.endsWith('/runs')) return usesIdeQueue(ctx.judge, d) ? enqueueIdeRun(ctx, d) : startRun(ctx, d)
  const sourceHash = await hash(source)
  check(variant(d.statement, b.language, source) >= 0 ||
    vivaSample(ctx.judge?.viva?.samples, d.id, b.language, sourceHash), 'SYNTHETIC_SAMPLE_REQUIRED', 422)
  const sid = id()
  const insert = q(
    'INSERT INTO submissions(id,delivery_id,student_id,revision_id,language,source_code,source_sha256,accepted_at) VALUES(?,?,?,?,?,?,?,unixepoch())',
    sid,
    d.id,
    user.id,
    d.revision_id,
    b.language,
    source,
    sourceHash,
  )
  return save([insert], { submission_id: sid, language: b.language }, 201, sid)
}
