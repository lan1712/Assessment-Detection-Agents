import { hash } from './core.mjs'

// These are completed external QA scans. External IDs are aliases, while the
// gradebook requires local UUIDs. Only these two exact mappings are imported.
export const reports = [
  { scan: 'scan_966f194b1fc0', suffix: '33b53bd489', variant: 'rename' },
  { scan: 'scan_1dc0405dda9b', suffix: 'bbb0b0badd', variant: 'prefix' },
]
const original = `def max_subarray_sum(nums: list[int]) -> int:
    if not nums:
        return 0
    current = best = nums[0]
    for x in nums[1:]:
        current = max(x, current + x)
        best = max(best, current)
    return best


if __name__ == "__main__":
    print(max_subarray_sum([-2, 1, -3, 4, -1, 2, 1, -5, 4]))
`
const prefix = `def max_subarray_sum(nums: list[int]) -> int:
    if len(nums) == 0:
        return 0
    prefix = [0]
    for value in nums:
        prefix.append(prefix[-1] + value)
    return max(prefix[end] - prefix[start]
               for end in range(1, len(prefix))
               for start in range(end))


if __name__ == "__main__":
    print(max_subarray_sum([-2, 1, -3, 4, -1, 2, 1, -5, 4]))`
export async function importQaReport(db, key, report, request = fetch) {
  const q = (sql, ...args) => db.prepare(sql).bind(...args)
  const existing = await q('SELECT batch_id FROM scans WHERE provider=? AND external_id=?','GROUP11',report.scan).first()
  if (existing) return
  const qaClass = await q("SELECT c.id,c.lecturer_id FROM classes c JOIN demo_users u ON u.id=c.lecturer_id WHERE c.id=? AND u.username='demo_lecturer'","5a8c2ef2-44d3-4191-a645-4c32a25e51b1").first()
  if (!qaClass) throw Error('Missing synthetic class')
  const response = await request('https://developer.codesimilardetect.id.vn/api/v1/similarity/scans/'+report.scan,{
    headers:{'X-API-Key':key},redirect:'error',signal:AbortSignal.timeout(12000),
  })
  if (!response.ok) throw Error('Scan GET failed: '+response.status)
  const result = await response.json()
  if (result.scan_id!==report.scan || result.status!=='done' || result.results?.length!==2) throw Error('Incomplete scan')
  const localId = async name => {
    const h = await hash(report.scan+'/'+name)
    return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32)
  }
  const [assessment,rev,delivery,batch,test] = await Promise.all(['assessment','revision','delivery','batch','test'].map(localId))
  const rows = []
  for (const label of ['a','b']) {
    const peer = label==='a'?'b':'a'
    const submission = label+'-'+report.suffix
    const student = await q('SELECT id FROM demo_users WHERE username=?','qa_csd_stage_'+label).first()
    const match = result.results.find(r=>r.submission_id===submission)
    const source = label==='a'?original:report.variant==='rename'?original.replaceAll('current','running_sum').replaceAll('best','highest').replaceAll('nums','values'):prefix
    if (!student || match?.student_id!=='qa-'+label || match.matched_with_submission_id!==peer+'-'+report.suffix ||
        !Number.isFinite(match.max_similarity) || match.max_similarity<0 || match.max_similarity>100 ||
        !Array.isArray(match.matched_lines) || !match.matched_lines.every(r=>Number.isInteger(r.from_line) && Number.isInteger(r.to_line) &&
          r.from_line>=1 && r.to_line>=r.from_line && r.to_line<=source.trimEnd().split('\n').length)) throw Error('Invalid scan mapping')
    rows.push({id:await localId(submission),student:student.id,source,source_sha256:await hash(source),ranges:match.matched_lines,percent:match.max_similarity})
  }
  rows.sort((a,b)=>a.id<b.id?-1:1)
  const [left,right]=rows
  if (left.percent!==right.percent) throw Error('Asymmetric pair')
  const writes = [
    q('INSERT INTO assessments(id,lecturer_id) VALUES (?,?)',assessment,qaClass.lecturer_id),
    q("INSERT INTO revisions(id,assessment_id,version,title,statement,format) VALUES (?,?,1,?,?,'TEXT')",rev,assessment,'Max subarray · QA '+report.variant,'Find the maximum sum of a contiguous subarray.'),
    q("INSERT INTO languages(revision_id,language,runtime,template,editable_lines) VALUES (?,'python','python-v1','','[]')",rev),
    q("INSERT INTO criteria(revision_id,criterion_key,description,max_cents,ordinal) VALUES (?,'correctness','Maximum sum',1000,1)",rev),
    q("INSERT INTO tests(id,revision_id,ordinal,visibility,input,expected_output,origin,verified,selected) VALUES (?,?,1,'PUBLIC','1 2','3','MANUAL',1,1)",test,rev),
    q('UPDATE revisions SET approved_at=unixepoch() WHERE id=?',rev),
    q("INSERT INTO deliveries(id,class_id,revision_id,opens_at,deadline_at,mode,status) VALUES(?,?,?,unixepoch()-60,unixepoch()+600,'MANUAL','OPEN')",delivery,qaClass.id,rev),
  ]
  for (const r of rows) writes.push(
    q("INSERT INTO recipients(delivery_id,student_id,origin) VALUES (?,?,'DIRECT')",delivery,r.student),
    q("INSERT INTO submissions(id,delivery_id,student_id,revision_id,language,source_code,source_sha256,accepted_at) VALUES (?,?,?,?,'python',?,?,unixepoch())",r.id,delivery,r.student,rev,r.source,r.source_sha256),
  )
  writes.push(
    q("INSERT INTO batches(id,delivery_id,reason,closed_at,snapshot_hash,accepted_count) VALUES (?,?,'GRADE_NOW',unixepoch(),?,2)",batch,delivery,await hash(JSON.stringify(rows.map(({id,source_sha256})=>({id,source_sha256}))))),
    q("UPDATE scans SET provider='GROUP11',availability='AVAILABLE',external_id=? WHERE batch_id=? AND language='python'",report.scan,batch),
    q("INSERT INTO pairs(batch_id,language,left_id,right_id,percent_bp,left_lines,right_lines) VALUES (?,'python',?,?,?,?,?)",batch,left.id,right.id,Math.round(left.percent*100),JSON.stringify(left.ranges),JSON.stringify(right.ranges)),
  )
  await db.batch(writes)
}
