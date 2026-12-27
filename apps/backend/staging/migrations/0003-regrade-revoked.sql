DROP TRIGGER review_guard;
CREATE TRIGGER review_guard BEFORE INSERT ON decisions BEGIN
 SELECT CASE WHEN NEW.published_at<>unixepoch() OR NOT EXISTS(
 SELECT 1 FROM evaluations e JOIN frozen f USING(submission_id)
 JOIN deliveries d ON d.id=f.delivery_id JOIN classes c ON c.id=d.class_id
 JOIN scans s ON s.batch_id=f.batch_id AND s.language=f.language
 LEFT JOIN decisions last ON last.submission_id=e.submission_id AND last.revision=(
   SELECT max(p.revision) FROM decisions p WHERE p.submission_id=e.submission_id)
 WHERE e.submission_id=NEW.submission_id AND NEW.revision=max(coalesce(last.revision+1,0),e.revision)
 AND ((NEW.decision='AUTO' AND NEW.actor_id IS NULL AND NEW.final_cents=e.proposed_cents
       AND NEW.teacher_feedback IS NULL AND NEW.viva_confirmed=0
       AND EXISTS(SELECT 1 FROM publication_candidates a WHERE a.submission_id=e.submission_id))
 OR (c.lecturer_id=NEW.actor_id AND (
    (NEW.decision='REVOKE' AND last.decision IN('AUTO','ADJUST','KEEP'))
    OR (NEW.decision IN('KEEP','ADJUST') AND (last.decision IS NULL OR last.decision='REVOKE' OR NEW.decision='ADJUST')
       AND e.ready=1 AND e.held=0
       AND ((e.risk IS NOT NULL AND s.availability='AVAILABLE'
         AND EXISTS(SELECT 1 FROM frozen x WHERE x.batch_id=f.batch_id AND x.language=f.language AND x.submission_id<>f.submission_id))
         OR (e.risk IS NULL AND s.availability='UNAVAILABLE' AND s.reason='NO_PEER'
         AND (SELECT count(*) FROM frozen x WHERE x.batch_id=f.batch_id AND x.language=f.language)=1))
       AND (e.risk IS NOT 'high' OR (NEW.viva_confirmed=1 AND (SELECT count(*) FROM viva WHERE submission_id=e.submission_id) BETWEEN 2 AND 3))
       AND (NEW.decision='ADJUST' OR e.proposed_cents=NEW.final_cents))
 ))))
 THEN RAISE(ABORT,'REVIEW_BLOCKED') END;
END;
DROP TRIGGER no_late_hold;
CREATE TRIGGER guard_revoked_evaluation BEFORE UPDATE ON evaluations
WHEN EXISTS(SELECT 1 FROM decisions WHERE submission_id=OLD.submission_id)
 AND (NEW.held<>OLD.held OR (SELECT decision FROM decisions WHERE submission_id=OLD.submission_id ORDER BY revision DESC LIMIT 1)<>'REVOKE')
BEGIN SELECT RAISE(ABORT,'ALREADY_PUBLISHED'); END;
