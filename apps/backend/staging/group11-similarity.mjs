const endpoint = 'https://developer.codesimilardetect.id.vn/api/v1/similarity/scans'
export const syntheticSource = [
  'def longest_descent(values):',
  '    best = current = 0',
  '    previous = None',
  '    for value in values:',
  '        current = current + 1 if previous is not None and previous > value else 1',
  '        best = max(best, current)',
  '        previous = value',
  '    return best',
  '',
  'print(longest_descent(list(map(int, input().split()))))',
].join('\n')

export async function advanceSimilarity(env, request = fetch) {
  const {DB: db, GROUP11_SIMILARITY_KEY: key, GROUP11_SYNTHETIC_BATCH: batch} = env
  if (!batch || !key) throw Error('Missing isolated scan configuration')
  const q = (sql, ...args) => db.prepare(sql).bind(...args)
  const scan = await q("SELECT * FROM scans WHERE batch_id=? AND language='python'", batch).first()
  if (!scan || scan.availability !== 'WAITING') return
  const {results: rows} = await q(`SELECT s.id submission_id,s.student_id,s.source_code,s.delivery_id
    FROM frozen f JOIN submissions s ON s.id=f.submission_id AND s.source_sha256=f.source_sha256
    JOIN demo_users u ON u.id=s.student_id
    WHERE f.batch_id=? AND f.language='python' AND u.username IN ('qa_csd_stage_a','qa_csd_stage_b')
    ORDER BY s.id`,batch).all()
  if (rows.length !== 2 || rows.some(r => r.source_code !== syntheticSource) ||
      rows[0].student_id === rows[1].student_id || rows[0].delivery_id !== rows[1].delivery_id)
    throw Error('Unexpected synthetic batch')
  const headers = {'X-API-Key': key, 'Content-Type':'application/json'}
  if (!scan.external_id) {
    const pending = "batch_id=? AND language='python' AND provider='GROUP11' AND external_id IS NULL AND availability='WAITING'"
    const failed = "UPDATE scans SET availability='UNAVAILABLE',reason='PROVIDER_ERROR' WHERE " + pending
    if (scan.provider === 'GROUP11') {
      // Allow an active POST to finish. A stale claim has an unknown remote outcome.
      await q(failed + " AND NOT EXISTS (SELECT 1 FROM events WHERE resource_id=? AND action='GROUP11_POST_CLAIMED' AND occurred_at>unixepoch()-60)", batch, batch).run()
      return
    }
    const claimId = crypto.randomUUID()
    const [claim] = await db.batch([
      q("UPDATE scans SET provider='GROUP11' WHERE batch_id=? AND language='python' AND provider='MOCK' AND external_id IS NULL AND availability='WAITING' RETURNING batch_id", batch),
      q("INSERT INTO events SELECT ?,NULL,?,'GROUP11_POST_CLAIMED',unixepoch(),? WHERE changes()=1", claimId, batch, claimId),
    ])
    if (!claim.results.length) return
    try {
      const response = await request(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),headers,body:JSON.stringify({
        assignment_id:rows[0].delivery_id, language:'python',template_code:'',
        submissions:rows.map(({submission_id,student_id,source_code})=>({submission_id,student_id,source_code})),
      })})
      if (!response.ok) throw Error('Similarity POST HTTP '+response.status)
      const result = await response.json()
      if (typeof result.scan_id !== 'string' || !/^[\w-]{1,200}$/.test(result.scan_id)) throw Error('Invalid scan ID')
      await q('UPDATE scans SET external_id=? WHERE ' + pending,result.scan_id,batch).run()
    } catch (error) {
      await q(failed, batch).run()
      throw error
    }
    return
  }
  const response = await request(endpoint+'/'+encodeURIComponent(scan.external_id),{
    headers,redirect:'error',signal:AbortSignal.timeout(12000),
  })
  if (response.status === 404) {
    // Give a newly accepted scan five minutes to become visible to GET.
    await q(`UPDATE scans SET availability='UNAVAILABLE',reason='PROVIDER_ERROR'
      WHERE batch_id=? AND language='python' AND provider='GROUP11' AND external_id=? AND availability='WAITING'
        AND NOT EXISTS (SELECT 1 FROM events WHERE resource_id=? AND action='GROUP11_POST_CLAIMED'
          AND occurred_at>unixepoch()-300)`, batch, scan.external_id, batch).run()
    return
  }
  if (!response.ok) throw Error('Similarity GET HTTP '+response.status)
  const result = await response.json()
  if (result.scan_id !== scan.external_id) throw Error('Scan ID mismatch')
  if (result.status === 'processing' || result.status === 'queued') return
  if (result.status !== 'done' || result.results?.length !== 2) throw Error('Incomplete provider scan')
  const pair = rows.map((r,i) => {
    const match = result.results.find(item => item.submission_id === r.submission_id)
    if (!match || match.student_id !== r.student_id || match.matched_with_submission_id !== rows[1-i].submission_id ||
      !Number.isFinite(match.max_similarity) || match.max_similarity<0 || match.max_similarity>100 ||
      !Array.isArray(match.matched_lines) || !match.matched_lines.length) throw Error('Incomplete pair evidence')
    const lines = match.matched_lines.map(({from_line,to_line}) => {
      if (!Number.isInteger(from_line) || !Number.isInteger(to_line) || from_line<1 ||
        from_line>to_line || to_line>syntheticSource.split('\n').length) throw Error('Invalid provider range')
      return {from_line,to_line}
    })
    return {lines,bp:Math.round(match.max_similarity*100)}
  })
  if (pair[0].bp !== pair[1].bp) throw Error('Asymmetric provider scores')
  await db.batch([
    q("UPDATE scans SET availability='AVAILABLE' WHERE batch_id=? AND language='python' AND provider='GROUP11' AND external_id=? AND availability='WAITING'",batch,scan.external_id),
    q("INSERT INTO pairs(batch_id,language,left_id,right_id,percent_bp,left_lines,right_lines) SELECT ?,'python',?,?,?,?,? WHERE changes()=1",
      batch,rows[0].submission_id,rows[1].submission_id,pair[0].bp,JSON.stringify(pair[0].lines),JSON.stringify(pair[1].lines)),
  ])
}
