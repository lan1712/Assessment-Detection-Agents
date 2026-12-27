import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { apiRequest } from './shared/api/client.ts'
import { ApiError } from './shared/api/errors.ts'
import { useAuth } from './features/auth/useAuth.ts'
import { samples, statement, maximumStatement } from '../../../contracts/staging-samples.mjs'
import './stage.css'

type Course = { id: string; name: string }
type Delivery = {
  id: string
  status: string
  deadline_at: string
  class_id: string
  revision_id: string
}
type Revision = { revision_id: string; title: string; approved: boolean; version: number }
type Test = { verified: boolean; id: string; input: string; expected_output: string; visibility: string }
type Score = {
  submission_id: string
  student_code: string
  status: string
  language: string
  revision: number
  held: boolean
  can_regrade?: boolean
  proposed_score?: number
  final_score?: number
  risk?: string
  reason?: string
  blocker_code?: string
  max_similarity?: number
}
type Detail = {
  title: string
  statement: string
  public_tests: Test[]
  languages: { language: 'python' | 'cpp' }[]
}
const statuses: Record<string, string> = {
  PUBLISHED: 'Đã công bố',
  PENDING_REVIEW: 'Chờ duyệt',
  WAITING_DEADLINE: 'Đã chấm, chờ đến hạn công bố',
  MEET_LECTURER: 'Gặp giảng viên để vấn đáp',
  SUBMITTED: 'Đã nộp',
  GRADING: 'Đang chấm',
  FAILED: 'Bị chặn',
  HELD: 'Đang giữ điểm',
  OPEN: 'Đang nhận bài',
  CLOSED: 'Đã đóng',
  COMPLETED: 'Hoàn tất',
  SCHEDULED: 'Chưa mở',
}
const label = (s: string) => statuses[s] ?? s
const when = (date: string) => new Date(date).toLocaleString('vi-VN')
function explain(e: unknown) {
  if (e instanceof ApiError) {
    if (e.code === 'SYNTHETIC_SAMPLE_REQUIRED')
      return 'Mock chưa có bộ mẫu cho thao tác này. Chỉ đề tổng hai số có thể giao cho lớp.'
    if (e.code === 'INVALID_TEST_SET')
      return 'Cần test công khai và đáp án hợp lệ. Hãy tải lại và kiểm tra bộ test.'
    if (e.code === 'NO_MORE_TESTS' || e.code === 'LIMIT_REACHED')
      return 'Đã hết mẫu mới hoặc bộ test đã đủ 10 ca.'
    if (e.code === 'GEMINI_NOT_CONFIGURED') return 'Gemini chưa được bật trên Worker. Chưa tạo test.'
    if (e.code === 'FREE_TIER_UNVERIFIED')
      return 'Không xác minh được dự án miễn phí. Kiểm tra token và billing.'
    if (e.code === 'SYNTHETIC_CONFIRMATION_REQUIRED')
      return 'Nội dung đề khác bản đã lưu. Kiểm tra lại phiên bản đề.'
    if (e.code === 'AI_RATE_LIMIT') return 'Gemini đã hết hạn mức. Không tự động thử lại.'
    if (e.code === 'INVALID_EVIDENCE' || e.code === 'AI_OUTCOME_UNKNOWN')
      return 'Không nhận được bộ test hợp lệ từ Gemini. Bản nháp được giữ nguyên.'
    return e.code ?? e.message
  }
  return e instanceof Error ? e.message : 'Vui lòng thử lại.'
}
function useApi() {
  const { accessToken } = useAuth()
  return <T,>(
    path: string,
    body?: Record<string, unknown> | FormData,
    method = body ? 'POST' : 'GET',
    approval?: string,
  ) =>
    apiRequest<T>('/api/v2' + path, {
      token: accessToken!,
      body,
      method,
      headers:
        method === 'POST'
          ? {
              'Idempotency-Key': crypto.randomUUID(),
              ...(approval ? { 'X-Gemini-Synthetic': approval } : {}),
            }
          : {},
    })
}
function useData<T>(path: string, version = 0) {
  const call = useApi()
  const [value, set] = useState<{ path: string; version: number; data?: T; error?: string }>({
    path: '',
    version: -1,
  })
  useEffect(() => {
    let active = true
    if (path)
      call<T>(path)
        .then((data) => {
          if (active) set({ path, version, data })
        })
        .catch((e) => {
          if (active) set({ path, version, error: explain(e) })
        })
    return () => {
      active = false
    }
  }, [path, version])
  return value.path === path && (!path.endsWith('/result/me') || version === value.version)
    ? value
    : { path, version }
}
function Action({
  children,
  run,
  secondary = false,
  disabled = false,
}: {
  children: ReactNode
  run: () => Promise<unknown>
  secondary?: boolean
  disabled?: boolean
}) {
  const [busy, setBusy] = useState(false),
    [msg, notice] = useState('')
  return (
    <span>
      <button
        className={'button ' + (secondary ? 'button-secondary' : 'button-primary')}
        disabled={busy || disabled}
        onClick={async () => {
          setBusy(true)
          notice('')
          try {
            await run()
          } catch (e) {
            notice(explain(e))
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? 'Đang xử lý…' : children}
      </button>
      {msg && <small role="alert">{msg}</small>}
    </span>
  )
}
function Panel({ title, children, error }: { title: string; children: ReactNode; error?: string }) {
  return (
    <section className="panel">
      <h2>{title}</h2>
      {error ? <p role="alert">{error}</p> : children}
    </section>
  )
}
const localDate = () =>
  new Date(Date.now() + (15 - new Date().getTimezoneOffset()) * 60000).toISOString().slice(0, 16)
function Teaching({ course, reload, version }: { course: string; reload: () => void; version: number }) {
  const call = useApi(),
    base = '/classes/' + course
  const [code, setCode] = useState(''),
    [members, setMembers] = useState(''),
    [direct, setDirect] = useState('')
  const [deadline, setDeadline] = useState(localDate),
    [mode, setMode] = useState('AUTO')
  const [problem, setProblem] = useState(statement)
  const [title, setTitle] = useState('Tổng hai số'),
    [selected, select] = useState('')
  const revisions = useData<Revision[]>('/revisions', version)
  const roster = useData<{ student_code: string }[]>(base + '/members', version)
  const revision = revisions.data?.find((r) => r.revision_id === selected) ?? revisions.data?.[0]
  const rid = revision?.revision_id,
    rev = '/revisions/' + rid
  const tests = useData<{ tests: Test[] }>(rid ? rev + '/tests' : '', version)
  const split = (s: string) =>
    s
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
  return (
    <>
      <Panel title="Thành viên lớp" error={roster.error}>
        <p>{roster.data?.map((s) => s.student_code).join(' · ') || 'Chưa có thành viên'}</p>
        <div className="flow">
          <input
            aria-label="MSSV"
            placeholder="DEMO01, DEMO02, DEMO03"
            value={members}
            onChange={(e) => setMembers(e.target.value)}
          />
          <Action
            disabled={!members.trim()}
            run={async () => {
              await call(base + '/members', { action: 'ADD', student_codes: split(members) })
              setMembers('')
              reload()
            }}
          >
            Thêm vào lớp
          </Action>
          <Action
            secondary
            run={async () =>
              setCode((await call<{ join_code: string }>(base + '/join-code', {})).join_code)
            }
          >
            Cấp mã tham gia
          </Action>
        </div>
        {code && (
          <p>
            Mã dùng trong 24 giờ <code>{code}</code>
          </p>
        )}
      </Panel>
      <Panel title="Soạn đề · C++17 và Python" error={revisions.error}>
        <label>
          Nội dung đề
          <textarea maxLength={20000} value={problem} onChange={(e) => setProblem(e.target.value)} />
        </label>
        <div className="flow">
          <button
            className="button button-secondary"
            onClick={() => {
              setProblem(statement)
              setTitle('Tổng hai số')
            }}
          >
            Dùng đề tổng hai số
          </button>
          <button
            className="button button-secondary"
            onClick={() => {
              setProblem(maximumStatement)
              setTitle('Số lớn hơn')
            }}
          >
            Dùng đề số lớn hơn
          </button>
        </div>
        <p>
          Đề tự nhập được lưu nháp. Mock chỉ sinh test cho hai đề mẫu. Mẫu số lớn hơn chỉ dùng thử bước
          duyệt test.
        </p>
        <p>
          Kịch bản Mock cho ba bài cùng ngôn ngữ dùng mẫu A, B, C lần lượt để thử rủi ro thấp, trung bình
          và cao. Mẫu trùng nhau cần vấn đáp. Một bài duy nhất trong nhóm ngôn ngữ cần duyệt tay.
        </p>
        <div className="flow">
          <input aria-label="Tên đề" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Action
            run={async () => {
              const result = await call<Revision>('/revisions', {
                title,
                statement: problem.trim(),
                format: 'TEXT',
                languages: ['cpp', 'python'].map((language) => ({
                  language,
                  template: '',
                  editable_lines: [],
                })),
                rubric: [{ key: 'correctness', description: 'Đúng yêu cầu đề bài', max_score: 10 }],
              })
              select(result.revision_id)
              reload()
            }}
          >
            Tạo đề nháp
          </Action>
        </div>
        {revision && (
          <>
            <label>
              Phiên bản đề
              <select aria-label="Chọn bản đề" value={rid} onChange={(e) => select(e.target.value)}>
                {revisions.data?.map((r) => (
                  <option key={r.revision_id} value={r.revision_id}>
                    {r.title} · {r.approved ? 'Đã duyệt' : 'Nháp'} · {r.revision_id.slice(0, 6)}
                  </option>
                ))}
              </select>
            </label>
            <p>
              {tests.data?.tests.filter((t) => t.visibility === 'PUBLIC').length ?? 0} test công khai ·{' '}
              {tests.data?.tests.filter((t) => t.visibility === 'HIDDEN').length ?? 0} test ẩn
            </p>
            {!revision.approved && (
              <p>
                Gemini chỉ nhận nội dung đề trùng với phiên bản đã lưu. Đề xuất chưa kiểm chứng được giữ
                ở bản nháp và không dùng để chấm.
              </p>
            )}
            {tests.error && <p role="alert">{tests.error}</p>}
            {tests.data?.tests.map((t) => (
              <div className="flow" key={t.id}>
                <b>{t.visibility === 'PUBLIC' ? 'Công khai' : 'Ẩn'}</b>
                <span>
                  {!t.verified
                    ? 'Gemini · Đề xuất chưa kiểm chứng'
                    : t.input.split(' ').some((v) => Math.abs(Number(v)) === 1000)
                      ? 'Biên'
                      : t.input.split(' ').some((v) => Number(v) <= 0)
                        ? 'Đặc biệt'
                        : 'Cơ bản'}
                </span>
                {t.verified && <b>Mock</b>}
                <code>
                  {t.input} → {t.expected_output}
                </code>
                {!revision.approved && (
                  <Action
                    secondary
                    run={async () => {
                      await call(rev + '/tests/' + t.id, undefined, 'DELETE')
                      reload()
                    }}
                  >
                    Xóa
                  </Action>
                )}
              </div>
            ))}
            {!revision.approved ? (
              <div className="flow">
                <Action
                  key={'gemini' + rev}
                  disabled={!problem.trim() || (tests.data?.tests.length ?? 0) >= 10}
                  run={async () => {
                    const text = problem.trim()
                    if (
                      !confirm(
                        'Xác nhận đề synthetic, không có dữ liệu thật hoặc test ẩn. Gửi phần đề sau tới Gemini để đề xuất test? Lượt gọi dùng hạn mức miễn phí.\n\n' +
                          text,
                      )
                    )
                      return
                    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
                    const approval = Array.from(new Uint8Array(bytes), (v) =>
                      v.toString(16).padStart(2, '0'),
                    ).join('')
                    await call(rev + '/test-drafts', { count: 4 }, 'POST', approval)
                    reload()
                  }}
                >
                  Sinh test bằng Gemini
                </Action>
                <Action
                  key={rev}
                  disabled={(tests.data?.tests.length ?? 0) >= 10}
                  secondary
                  run={async () => {
                    await call(rev + '/test-drafts', { count: 4 })
                    reload()
                  }}
                >
                  Sinh thêm test Mock
                </Action>
                <Action
                  disabled={
                    tests.data?.tests.some((t) => !t.verified) ||
                    !tests.data?.tests.some((t) => t.visibility === 'PUBLIC')
                  }
                  run={async () => {
                    await call(rev + '/approve', { test_ids: tests.data?.tests.map((t) => t.id) })
                    reload()
                  }}
                >
                  Duyệt bộ test
                </Action>
              </div>
            ) : (
              <>
                <div className="flow">
                  <label>
                    Hạn nộp
                    <input
                      type="datetime-local"
                      value={deadline}
                      onChange={(e) => setDeadline(e.target.value)}
                    />
                  </label>
                  <label>
                    Chốt đợt
                    <select value={mode} onChange={(e) => setMode(e.target.value)}>
                      <option value="AUTO">Tự động khi hết hạn</option>
                      <option value="MANUAL">Grade Now thủ công</option>
                    </select>
                  </label>
                </div>
                <label>
                  Thêm MSSV ngoài lớp (tùy chọn)
                  <input value={direct} onChange={(e) => setDirect(e.target.value)} />
                </label>
                <Action
                  run={async () => {
                    await call('/deliveries', {
                      class_id: course,
                      revision_id: rid,
                      mode,
                      opens_at: new Date().toISOString(),
                      deadline_at: new Date(deadline).toISOString(),
                      student_codes: split(direct),
                    })
                    reload()
                    setDirect('')
                  }}
                >
                  Giao bài cho lớp
                </Action>
              </>
            )}
          </>
        )}
      </Panel>
    </>
  )
}
function Review({ row, path, reload }: { row: Score; path: string; reload: () => void }) {
  const call = useApi(),
    sub = path + '/submissions/' + row.submission_id
  const [verified, verify] = useState(false),
    [feedback, comment] = useState(''),
    [reason, reasonSet] = useState(''),
    [score, change] = useState(String(row.final_score ?? row.proposed_score ?? ''))
  const high = row.risk === 'high',
    published = row.status === 'PUBLISHED'
  const viva = useData<{ question: string; expected_answer: string; evidence_lines: {from_line: number; to_line: number}[] }[]>(high ? sub + '/viva' : '')
  const hasEvidence = !!viva.data && viva.data.length >= 2 && viva.data.length <= 3 &&
    viva.data.every(item => item.evidence_lines.length > 0)
  const pairs = useData<{ pairs: { left_id: string; right_id: string; percent: number }[] }>(
    sub + '/pairs',
  )
  const src = useData<{ source_code: string }>(sub + '/source')
  const review = async (decision: string) => {
    if (
      !confirm(
        decision === 'REVOKE'
          ? 'Thu hồi kết quả đã công bố?'
          : 'Công bố điểm cho ' + row.student_code + '?',
      )
    )
      return
    await call(sub + '/review', {
      decision,
      revision: row.revision,
      ...(decision === 'REVOKE'
        ? {}
        : { viva_confirmed: verified, teacher_feedback: feedback.trim() || undefined }),
      ...(decision === 'KEEP' ? {} : { private_reason: reason }),
      ...(decision === 'ADJUST' ? { final_score: Number(score) } : {}),
    })
    reload()
  }
  return (
    <div className="details">
      <pre>{src.data?.source_code ?? src.error}</pre>
      {pairs.data?.pairs.map((p) => (
        <p key={p.left_id + p.right_id}>
          Bài {(p.left_id === row.submission_id ? p.right_id : p.left_id).slice(0, 8)} · {p.percent}%
          tương đồng Mock
        </p>
      ))}
      {high && (
        <>
          <h3>Viva trực tiếp · Mock · Riêng giảng viên</h3>
          <p>Giữ điểm đến khi giảng viên vấn đáp và quyết định. Không có hạn trả lời.</p>
          {viva.error && <p role="alert">{viva.error}</p>}
          {viva.data?.map((x) => (
            <p key={x.question}>
              {x.evidence_lines.map(r => `Dòng ${r.from_line}–${r.to_line}`).join(', ')} · {x.question} <b>{x.expected_answer}</b>
            </p>
          ))}
          {viva.data && !hasEvidence && <p role="alert">Hồ sơ Viva thiếu vùng dòng. Điểm tiếp tục được giữ.</p>}
          <label>
            <input type="checkbox" disabled={!hasEvidence} checked={verified} onChange={(e) => verify(e.target.checked)} /> Đã
            vấn đáp trực tiếp
          </label>
        </>
      )}
      {row.proposed_score != null && (
        <>
          <div className="flow">
            <label>
              Điểm điều chỉnh
              <input
                type="number"
                min="0"
                max="10"
                step="0.01"
                value={score}
                onChange={(e) => change(e.target.value)}
              />
            </label>
            <label>
              Nhận xét công khai
              <input value={feedback} onChange={(e) => comment(e.target.value)} />
            </label>
            <label>
              Lý do nội bộ
              <input value={reason} onChange={(e) => reasonSet(e.target.value)} />
            </label>
          </div>
          <div className="flow">
            {!published && (
              <Action
                secondary
                run={async () => {
                  await call(sub + '/hold', { revision: row.revision, hold: !row.held })
                  reload()
                }}
              >
                {row.held ? 'Gỡ giữ' : 'Giữ điểm'}
              </Action>
            )}
            {row.can_regrade && (
              <Action secondary run={async () => {
                if (!confirm('Chấm lại bài đã thu hồi? Điểm vẫn chờ giảng viên công bố.')) return
                await call(sub + '/regrade', { revision: row.revision })
                reload()
              }}>Chấm lại</Action>
            )}
            {!published && (
              <Action disabled={row.held || (high && (!hasEvidence || !verified))} run={() => review('KEEP')}>
                Duyệt và công bố
              </Action>
            )}
            <Action
              secondary
              disabled={row.held || (high && (!hasEvidence || !verified)) || !reason.trim() || !score}
              run={() => review('ADJUST')}
            >
              Điều chỉnh và công bố
            </Action>
            {published && (
              <Action secondary disabled={!reason.trim()} run={() => review('REVOKE')}>
                Thu hồi
              </Action>
            )}
          </div>
        </>
      )}
    </div>
  )
}
function Board({ d, version, reload }: { d: Delivery; version: number; reload: () => void }) {
  const path = '/deliveries/' + d.id,
    call = useApi()
  const rows = useData<Score[]>(path + '/gradebook', version)
  const jobs = useData<{
    items: { job_id: string; stage: string; state: string; blocker_code?: string }[]
  }>(path + '/jobs?limit=100', version)
  const [selected, pick] = useState('')
  return (
    <Panel title={'Bảng điểm · ' + label(d.status)} error={rows.error}>
      <div className="flow">
        <p>
          {when(d.deadline_at)} · {rows.data?.length ?? 0} bài nộp ·{' '}
          {rows.data?.filter((r) => r.status === 'PUBLISHED').length ?? 0} đã công bố
        </p>
        {['OPEN', 'CLOSED'].includes(d.status) && (
          <Action
            disabled={!rows.data?.length}
            run={async () => {
              const p = await call<{
                revision: number
                received: number
                class_name: string
                title: string
              }>(path + '/grade-preview')
              if (
                confirm(
                  p.class_name +
                    ' · ' +
                    p.title +
                    ' — Đóng nhận bài và chấm ' +
                    p.received +
                    ' bài ngay? Hạn công bố tự động giữ nguyên.',
                )
              ) {
                await call(path + '/grade-now', { confirm_close: true, revision: p.revision })
                reload()
              }
            }}
          >
            Grade Now
          </Action>
        )}
        <button className="button button-secondary" onClick={reload}>
          Làm mới
        </button>
      </div>
      {d.status === 'GRADING' && <p>Worker kiểm tra mỗi phút. Làm mới để xem tiến độ.</p>}
      {rows.data?.map((r) => (
        <article key={r.submission_id}>
          <div className="flow">
            <b>
              {r.student_code} · {r.language}
            </b>
            <code>{r.submission_id.slice(0, 8)}</code>
            <span>{label(r.status)}</span>
            <span>
              {r.reason ?? r.risk} {r.max_similarity != null ? r.max_similarity + '%' : ''}
            </span>
            <strong>{r.final_score ?? r.proposed_score ?? '—'} / 10</strong>
            <button
              className="button button-secondary"
              onClick={() => pick(selected === r.submission_id ? '' : r.submission_id)}
            >
              Chi tiết
            </button>
          </div>
          {r.blocker_code && <p role="alert">{r.blocker_code} · Cần dùng đúng bài mẫu.</p>}
          {selected === r.submission_id && (
            <Review key={r.revision + ':' + r.status} row={r} path={path} reload={reload} />
          )}
        </article>
      ))}
      <details>
        <summary>Job Monitoring ({jobs.data?.items.length ?? 0})</summary>
        {jobs.error}
        {jobs.data?.items.map((j) => (
          <p key={j.job_id}>
            {j.stage} · {j.state} {j.blocker_code}
          </p>
        ))}
      </details>
    </Panel>
  )
}
function Student({ d, version, reload }: { d: Delivery; version: number; reload: () => void }) {
  const call = useApi(),
    path = '/deliveries/' + d.id
  const detail = useData<Detail>(path, version)
  const result = useData<{
    status: string
    final_score?: number
    teacher_feedback?: string
    ai_feedback?: string
  }>(path + '/result/me', version)
  const [lang, setLang] = useState<'python' | 'cpp'>('python'),
    [variants, setVariants] = useState({ cpp: 0, python: 0 })
  const [draft, edit] = useState({ python: samples.python[0], cpp: samples.cpp[0] })
  const [note, setNote] = useState(''),
    [receipt, setReceipt] = useState('')
  const source = draft[lang],
    variant = variants[lang]
  const submit = async () => {
    if (!confirm('Mỗi sinh viên chỉ nộp một lần. Xác nhận nộp bài ' + lang + '?')) return
    const form = new FormData()
    form.set('language', lang)
    form.set('file', new File([source], lang === 'python' ? 'sum.py' : 'sum.cpp'))
    const r = await call<{ submission_id: string }>(path + '/submissions', form)
    setReceipt(r.submission_id)
    reload()
  }
  return (
    <Panel title={detail.data?.title ?? 'Bài tập'} error={detail.error}>
      <div className="flow">
        <p>
          {label(d.status)} · Hạn nộp {when(d.deadline_at)}
        </p>
        <button className="button button-secondary" onClick={reload}>
          Làm mới
        </button>
      </div>
      {receipt && (
        <p>
          Đã nhận bài <code>{receipt}</code>
        </p>
      )}
      {result.error && result.error !== 'NOT_FOUND' && <p role="alert">{result.error}</p>}
      {result.data && (
        <>
          <strong>{label(result.data.status)}</strong>
          {result.data.status === 'PUBLISHED' && (
            <>
              <h2>{result.data.final_score} / 10</h2>
              <p>{result.data.ai_feedback}</p>
              <p>{result.data.teacher_feedback}</p>
            </>
          )}
          {result.data.status === 'FAILED' && <p>Bài bị chặn. Báo giảng viên kiểm tra mẫu.</p>}
        </>
      )}
      <p>{detail.data?.statement}</p>
      {detail.data?.public_tests.map((t) => (
        <code key={t.input}>
          Test công khai · {t.input} → {t.expected_output}
        </code>
      ))}
      {d.status === 'OPEN' && result.error === 'NOT_FOUND' && !receipt && detail.data && (
        <>
          <div className="flow">
            <label>
              Ngôn ngữ
              <select
                value={lang}
                onChange={(e) => {
                  setLang(e.target.value as typeof lang)
                  setNote('')
                }}
              >
                {detail.data.languages.map((l) => (
                  <option value={l.language} key={l.language}>
                    {l.language === 'cpp' ? 'C++17' : 'Python'}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Bài mẫu
              <select
                value={variant}
                onChange={(e) => {
                  const next = Number(e.target.value)
                  edit({ ...draft, [lang]: samples[lang][next] })
                  setVariants({ ...variants, [lang]: next })
                  setNote('')
                }}
              >
                {['A', 'B', 'C'].map((v, i) => (
                  <option key={v} value={i}>
                    Mẫu {v}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="button button-secondary"
              onClick={() => {
                edit({ ...draft, [lang]: samples[lang][variant] })
                setNote('')
              }}
            >
              Nạp mẫu
            </button>
            <label>
              Đọc tệp
              <input
                type="file"
                accept={lang === 'cpp' ? '.cpp' : '.py'}
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  if (file.size > 262144 || !file.name.endsWith(lang === 'cpp' ? '.cpp' : '.py')) {
                    setNote('Kiểm tra đuôi tệp và giới hạn 256 KiB.')
                    return
                  }
                  const sourceFromFile = await file.text()
                  const index = samples[lang].indexOf(sourceFromFile.replaceAll('\r\n', '\n').trim())
                  if (index >= 0) setVariants((v) => ({ ...v, [lang]: index }))
                  edit((current) => ({ ...current, [lang]: sourceFromFile }))
                  setNote('')
                }}
              />
            </label>
          </div>
          <textarea
            aria-label="Mã nguồn"
            spellCheck={false}
            value={source}
            onChange={(e) => {
              edit({ ...draft, [lang]: e.target.value })
              setNote('')
            }}
          />
          <div className="flow">
            <Action
              secondary
              run={async () => {
                const run = await call<{ run_id: string }>(path + '/runs', {
                  language: lang,
                  source_code: source,
                  mode: 'RUN_TEST',
                })
                const r = await call<{ status: string; passed?: number; total?: number }>(path + '/runs/' + run.run_id)
                setNote(r.status === 'DONE' ? r.passed + '/' + r.total + ' test công khai'
                  : r.status === 'PROCESSING' ? 'Đang chạy test.' : 'Không thể hoàn tất lượt chạy trên Judge.')
              }}
            >
              Chạy test công khai
            </Action>
            <Action
              disabled={!samples[lang].includes(source.replaceAll('\r\n', '\n').trim())}
              run={submit}
            >
              Nộp bài
            </Action>
            <span>{note}</span>
          </div>
          {!samples[lang].includes(source.replaceAll('\r\n', '\n').trim()) && (
            <p role="alert">Chỉ nhận đúng mẫu A, B hoặc C trên staging.</p>
          )}
        </>
      )}
    </Panel>
  )
}
export function Stage() {
  const { user } = useAuth(),
    call = useApi(),
    path = useLocation().pathname
  const teacher = user?.role === 'lecturer'
  const [version, increase] = useState(0),
    reload = () => increase((x) => x + 1)
  const [name, setName] = useState(''),
    [selected, pick] = useState(''),
    [delivery, choose] = useState('')
  const courses = useData<Course[]>(teacher ? '/classes' : '', version)
  const course = selected || courses.data?.[0]?.id || ''
  const list = useData<Delivery[]>(
    teacher ? (course ? '/classes/' + course + '/deliveries' : '') : '/deliveries/me',
    version,
  )
  const rev = useData<Revision[]>(teacher ? '/revisions' : '', version)
  const d = list.data?.find((x) => x.id === delivery) ?? list.data?.[0]
  const setup = teacher && !path.includes('gradebook') && !path.includes('jobs')
  return (
    <div className="stage14">
      <header>
        <p className="eyebrow">Codentity · Staging v1.4</p>
        <h1>{teacher ? (setup ? 'Lớp và đề bài' : 'Chấm và công bố') : 'Bài tập của tôi'}</h1>
      </header>
      <aside>
        <b>MOCK · Chỉ dùng dữ liệu synthetic</b>
        <p>
          Lớp và bài nộp được lưu trên D1. Chấm điểm và Similarity được mô phỏng. Sinh test có nút
          Gemini riêng. Chạy test công khai qua Judge khi phiên thử được mở. Chỉ dùng bài mẫu, không nhập dữ liệu thật.
        </p>
      </aside>
      <Panel title={teacher ? 'Lớp học' : 'Tham gia lớp'} error={courses.error}>
        <div className="flow">
          {teacher && course && (
            <select
              aria-label="Lớp học"
              value={course}
              onChange={(e) => {
                pick(e.target.value)
                choose('')
              }}
            >
              {courses.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          {(setup || !teacher) && (
            <>
              <input
                aria-label={teacher ? 'Tên lớp' : 'Mã tham gia'}
                placeholder={teacher ? 'Tên lớp mới' : 'Mã tham gia'}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Action
                disabled={!name.trim()}
                run={async () => {
                  const c = await call<Course>(
                    teacher ? '/classes' : '/classes/join',
                    teacher ? { name } : { join_code: name },
                  )
                  pick(c.id)
                  setName('')
                  reload()
                }}
              >
                {teacher ? 'Tạo lớp' : 'Tham gia'}
              </Action>
            </>
          )}
          <button className="button button-secondary" onClick={reload}>
            Tải lại
          </button>
          {teacher && (
            <Link className="button button-secondary" to={setup ? '/lecturer/gradebook' : '/lecturer'}>
              {setup ? 'Xem bảng điểm' : 'Quản lý lớp'}
            </Link>
          )}
        </div>
      </Panel>
      {setup && course && <Teaching key={course} course={course} reload={reload} version={version} />}
      {(!teacher || course) && (
        <Panel title="Lần giao bài" error={list.error}>
          {list.data?.length === 0 && <p>Chưa có lần giao bài.</p>}
          {d && (
            <select aria-label="Lần giao bài" value={d.id} onChange={(e) => choose(e.target.value)}>
              {list.data?.map((x) => (
                <option key={x.id} value={x.id}>
                  {rev.data?.find((r) => r.revision_id === x.revision_id)?.title ?? 'Bài tập'} ·{' '}
                  {label(x.status)} · {when(x.deadline_at)} · {x.id.slice(0, 6)}
                </option>
              ))}
            </select>
          )}
        </Panel>
      )}
      {d &&
        (teacher ? (
          <Board key={d.id} d={d} reload={reload} version={version} />
        ) : (
          <Student key={d.id} d={d} reload={reload} version={version} />
        ))}
    </div>
  )
}
