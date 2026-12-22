-- Internal read model. Project error_code via Job-errors.json before serialization.
WITH scope AS (
 SELECT b.id FROM deliveries d JOIN classes c ON c.id=d.class_id
 JOIN batches b ON b.delivery_id=d.id
 WHERE c.lecturer_id=?1 AND d.id=?2
), targets AS (
 SELECT j.id,f.language FROM scope s JOIN frozen f ON f.batch_id=s.id
 JOIN jobs j ON j.submission_id=f.submission_id
 WHERE j.stage IN ('JUDGE','STATIC','ASSESS','VIVA')
 UNION ALL
 SELECT j.id,j.language FROM scope s JOIN jobs j ON j.batch_id=s.id
 WHERE j.stage='SIMILARITY'
)
SELECT j.id AS job_id,j.stage,j.state,j.generation,t.language,j.submission_id,
 j.attempts,j.max_attempts,j.error_code,j.available_at
FROM targets t JOIN jobs j ON t.id=j.id
WHERE NOT EXISTS (SELECT 1 FROM jobs n WHERE n.job_key=j.job_key AND n.generation>j.generation)
 AND (?3 IS NULL OR j.stage=?3) AND (?4 IS NULL OR j.state=?4)
 AND (?5 IS NULL OR t.language=?5) AND (j.stage,j.id)>(?6,?7)
ORDER BY j.stage,j.id LIMIT ?8;
