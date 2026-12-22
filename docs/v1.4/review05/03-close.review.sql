-- Example parameterized command. Never execute as a migration.
-- ?1 fresh batch id, ?2 delivery, ?3 preview revision, ?4 server snapshot digest,
-- ?5 server-selected reason, ?6 authenticated lecturer id (NULL only for scheduler).
INSERT INTO batches(id,delivery_id,reason,closed_at,snapshot_hash,accepted_count)
SELECT ?1,d.id,?5,unixepoch(),?4,
       (SELECT count(*) FROM submissions s WHERE s.delivery_id=d.id)
FROM deliveries d JOIN classes c ON c.id=d.class_id
WHERE d.id=?2 AND d.revision=?3 AND d.status IN ('OPEN','CLOSED')
 AND d.opens_at<=unixepoch()
 AND ((?5='GRADE_NOW' AND c.lecturer_id=?6)
   OR (?5='AUTO' AND ?6 IS NULL AND d.mode='AUTO' AND d.deadline_at<=unixepoch()))
 AND EXISTS(SELECT 1 FROM submissions s WHERE s.delivery_id=d.id)
 AND NOT EXISTS(SELECT 1 FROM batches b WHERE b.delivery_id=d.id)
RETURNING id AS batch_id,delivery_id,accepted_count,closed_at;
