-- Critical integrity checks. API still checks authenticated identity, payload and permissions.
CREATE TRIGGER approve_guard BEFORE UPDATE OF approved_at ON revisions
WHEN NEW.approved_at IS NOT NULL BEGIN
 SELECT CASE WHEN OLD.approved_at IS NOT NULL
 OR (SELECT coalesce(sum(max_cents),0) FROM criteria WHERE revision_id=NEW.id)<>1000
 OR NOT EXISTS(SELECT 1 FROM tests WHERE revision_id=NEW.id AND selected=1 AND visibility='PUBLIC')
 OR NOT EXISTS(SELECT 1 FROM languages WHERE revision_id=NEW.id)
 THEN RAISE(ABORT,'INVALID_REVISION') END;
END;
CREATE TRIGGER delivery_guard BEFORE INSERT ON deliveries BEGIN
 SELECT CASE WHEN NOT EXISTS(
 SELECT 1 FROM revisions r JOIN assessments a ON a.id=r.assessment_id JOIN classes c ON c.lecturer_id=a.lecturer_id
 WHERE r.id=NEW.revision_id AND c.id=NEW.class_id AND r.approved_at IS NOT NULL)
 THEN RAISE(ABORT,'INVALID_DELIVERY') END;
END;
CREATE TRIGGER submit_guard BEFORE INSERT ON submissions BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM deliveries WHERE id=NEW.delivery_id
 AND status='OPEN' AND unixepoch()>=opens_at AND unixepoch()<deadline_at AND NEW.accepted_at=unixepoch())
 THEN RAISE(ABORT,'WINDOW_CLOSED') END;
END;
CREATE TRIGGER submit_revision AFTER INSERT ON submissions BEGIN
 UPDATE deliveries SET revision=revision+1 WHERE id=NEW.delivery_id;
END;
CREATE TRIGGER freeze_hash BEFORE INSERT ON frozen BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM submissions WHERE id=NEW.submission_id AND source_sha256=NEW.source_sha256)
 THEN RAISE(ABORT,'STALE_SNAPSHOT') END;
END;
CREATE TRIGGER review_guard BEFORE INSERT ON decisions BEGIN
 SELECT CASE WHEN NEW.published_at<>unixepoch() OR NOT EXISTS(
 SELECT 1 FROM evaluations e JOIN frozen f USING(submission_id)
 JOIN deliveries d ON d.id=f.delivery_id JOIN classes c ON c.id=d.class_id
 JOIN scans s ON s.batch_id=f.batch_id AND s.language=f.language
 LEFT JOIN decisions last ON last.submission_id=e.submission_id AND last.revision=(
   SELECT max(p.revision) FROM decisions p WHERE p.submission_id=e.submission_id)
 WHERE e.submission_id=NEW.submission_id AND NEW.revision=coalesce(last.revision+1,e.revision)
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
CREATE TRIGGER no_late_hold BEFORE UPDATE ON evaluations
WHEN EXISTS(SELECT 1 FROM decisions WHERE submission_id=OLD.submission_id)
BEGIN SELECT RAISE(ABORT,'ALREADY_PUBLISHED'); END;
CREATE TRIGGER no_direct_approval BEFORE INSERT ON revisions WHEN NEW.approved_at IS NOT NULL
BEGIN SELECT RAISE(ABORT,'DRAFT_REQUIRED'); END;
CREATE TRIGGER lock_revision BEFORE UPDATE ON revisions WHEN OLD.approved_at IS NOT NULL
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_tests_INSERT BEFORE INSERT ON tests
WHEN EXISTS(SELECT 1 FROM revisions WHERE id IN (NEW.revision_id) AND approved_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_tests_UPDATE BEFORE UPDATE ON tests
WHEN EXISTS(SELECT 1 FROM revisions WHERE id IN (OLD.revision_id,NEW.revision_id) AND approved_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_tests_DELETE BEFORE DELETE ON tests
WHEN EXISTS(SELECT 1 FROM revisions WHERE id IN (OLD.revision_id) AND approved_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_languages_INSERT BEFORE INSERT ON languages
WHEN EXISTS(SELECT 1 FROM revisions WHERE id IN (NEW.revision_id) AND approved_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_languages_UPDATE BEFORE UPDATE ON languages
WHEN EXISTS(SELECT 1 FROM revisions WHERE id IN (OLD.revision_id,NEW.revision_id) AND approved_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_languages_DELETE BEFORE DELETE ON languages
WHEN EXISTS(SELECT 1 FROM revisions WHERE id IN (OLD.revision_id) AND approved_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_criteria_INSERT BEFORE INSERT ON criteria
WHEN EXISTS(SELECT 1 FROM revisions WHERE id IN (NEW.revision_id) AND approved_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_criteria_UPDATE BEFORE UPDATE ON criteria
WHEN EXISTS(SELECT 1 FROM revisions WHERE id IN (OLD.revision_id,NEW.revision_id) AND approved_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_criteria_DELETE BEFORE DELETE ON criteria
WHEN EXISTS(SELECT 1 FROM revisions WHERE id IN (OLD.revision_id) AND approved_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_decisions_UPDATE BEFORE UPDATE ON decisions
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_decisions_DELETE BEFORE DELETE ON decisions
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_submissions_UPDATE BEFORE UPDATE ON submissions
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_submissions_DELETE BEFORE DELETE ON submissions
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_frozen_UPDATE BEFORE UPDATE ON frozen
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_frozen_DELETE BEFORE DELETE ON frozen
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_batches_UPDATE BEFORE UPDATE ON batches
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER lock_batches_DELETE BEFORE DELETE ON batches
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER recipient_window BEFORE INSERT ON recipients
WHEN (SELECT status FROM deliveries WHERE id=NEW.delivery_id) NOT IN ('SCHEDULED','OPEN')
BEGIN SELECT RAISE(ABORT,'WINDOW_CLOSED'); END;
CREATE TRIGGER add_recipient_revision AFTER INSERT ON recipients BEGIN
 UPDATE deliveries SET revision=revision+1 WHERE id=NEW.delivery_id;
END;
CREATE TRIGGER remove_recipient_window BEFORE DELETE ON recipients
WHEN (SELECT status FROM deliveries WHERE id=OLD.delivery_id) NOT IN ('SCHEDULED','OPEN')
BEGIN SELECT RAISE(ABORT,'WINDOW_CLOSED'); END;
CREATE TRIGGER remove_recipient_revision AFTER DELETE ON recipients BEGIN
 UPDATE deliveries SET revision=revision+1 WHERE id=OLD.delivery_id;
END;
CREATE TRIGGER recipient_identity BEFORE UPDATE OF delivery_id,student_id ON recipients
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER fixed_delivery BEFORE UPDATE OF class_id,revision_id ON deliveries
BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END;
CREATE TRIGGER guard_schedule BEFORE UPDATE OF opens_at,deadline_at,mode ON deliveries
WHEN OLD.status NOT IN ('SCHEDULED','OPEN') OR NEW.revision<>OLD.revision+1 OR OLD.deadline_at<=unixepoch()
BEGIN SELECT RAISE(ABORT,'STALE_SCHEDULE'); END;

CREATE TRIGGER check_batch BEFORE INSERT ON batches BEGIN
 SELECT CASE WHEN NOT EXISTS(
   SELECT 1 FROM deliveries WHERE id=NEW.delivery_id AND status IN('OPEN','CLOSED')
   AND opens_at<=unixepoch() AND NEW.closed_at=unixepoch()
   AND (NEW.reason='GRADE_NOW' OR (mode='AUTO' AND deadline_at<=unixepoch())))
 OR NEW.accepted_count<>(SELECT count(*) FROM submissions WHERE delivery_id=NEW.delivery_id)
 THEN RAISE(ABORT,'INVALID_BATCH') END;
END;
CREATE TRIGGER materialize_batch AFTER INSERT ON batches BEGIN
 UPDATE deliveries SET status='GRADING',revision=revision+1,closed_at=coalesce(closed_at,NEW.closed_at)
 WHERE id=NEW.delivery_id AND status IN('OPEN','CLOSED');
 INSERT INTO scans(batch_id,language,provider,availability,reason)
 SELECT NEW.id,language,'MOCK',CASE WHEN count(*)=1 THEN 'UNAVAILABLE' ELSE 'WAITING' END, CASE WHEN count(*)=1 THEN 'NO_PEER' END
 FROM submissions WHERE delivery_id=NEW.delivery_id GROUP BY language;
 INSERT INTO frozen(submission_id,delivery_id,language,batch_id,source_sha256)
 SELECT id,delivery_id,language,NEW.id,source_sha256 FROM submissions WHERE delivery_id=NEW.delivery_id;
 SELECT CASE WHEN (SELECT count(*) FROM frozen WHERE batch_id=NEW.id)<>NEW.accepted_count
 THEN RAISE(ABORT,'INCOMPLETE_SNAPSHOT') END;
END;
CREATE TRIGGER prevent_reopen BEFORE UPDATE OF status ON deliveries
WHEN (OLD.status='COMPLETED' AND NEW.status<>'COMPLETED')
 OR (OLD.status='GRADING' AND NEW.status NOT IN('GRADING','COMPLETED'))
 OR (OLD.status='CLOSED' AND NEW.status IN('OPEN','SCHEDULED'))
 OR (NEW.status IN('GRADING','COMPLETED') AND NOT EXISTS(SELECT 1 FROM batches WHERE delivery_id=NEW.id))
BEGIN SELECT RAISE(ABORT,'INVALID_TRANSITION'); END;
CREATE TRIGGER class_owner_role BEFORE INSERT ON classes WHEN NOT EXISTS(
 SELECT 1 FROM demo_users u JOIN demo_slots s ON u.username=s.username
 WHERE u.id=NEW.lecturer_id AND s.role='LECTURER')
BEGIN SELECT RAISE(ABORT,'LECTURER_REQUIRED'); END;
CREATE TRIGGER recipient_role BEFORE INSERT ON recipients WHEN NOT EXISTS(
 SELECT 1 FROM demo_users u JOIN demo_slots s ON u.username=s.username
 WHERE u.id=NEW.student_id AND s.role='STUDENT')
BEGIN SELECT RAISE(ABORT,'STUDENT_REQUIRED'); END;
CREATE TRIGGER hold_revision BEFORE UPDATE OF held ON evaluations
WHEN NEW.held<>OLD.held AND NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'STALE_REVIEW'); END;
