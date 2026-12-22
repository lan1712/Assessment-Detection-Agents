-- Review 05. Empty local DB only. Enable foreign keys. Includes 00, 01, 02.
-- Isolated staging only. Keys are random 256-bit credentials, never human passwords.
CREATE TABLE IF NOT EXISTS demo_slots (
 username TEXT PRIMARY KEY NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('STUDENT','LECTURER')),
 key_hash TEXT UNIQUE NOT NULL CHECK(length(key_hash)=64)
);
CREATE TABLE IF NOT EXISTS demo_users (
 id TEXT PRIMARY KEY NOT NULL,
 username TEXT NOT NULL UNIQUE REFERENCES demo_slots(username),
 display_name TEXT NOT NULL,
 student_code TEXT UNIQUE
);
CREATE TABLE IF NOT EXISTS demo_sessions (
 user_id TEXT PRIMARY KEY NOT NULL REFERENCES demo_users(id),
 access_hash TEXT NOT NULL UNIQUE,
 refresh_hash TEXT NOT NULL UNIQUE,
 access_until INTEGER NOT NULL,
 refresh_until INTEGER NOT NULL
);

-- REVIEW ONLY. SQLite in memory after 00-staging.sql. No deployment.
-- All timestamps below are UTC Unix seconds. API generates UUIDs.
CREATE TABLE classes(
 id TEXT PRIMARY KEY NOT NULL, lecturer_id TEXT NOT NULL REFERENCES demo_users(id),
 name TEXT NOT NULL, join_hash TEXT UNIQUE, join_until INTEGER, revision INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX class_owner ON classes(lecturer_id,id);
CREATE TABLE members(
 class_id TEXT NOT NULL REFERENCES classes, student_id TEXT NOT NULL REFERENCES demo_users,
 active INTEGER NOT NULL CHECK(active IN(0,1)), PRIMARY KEY(class_id,student_id)
);
CREATE INDEX member_lookup ON members(student_id,active);
CREATE TABLE assessments(id TEXT PRIMARY KEY NOT NULL, lecturer_id TEXT NOT NULL REFERENCES demo_users);
CREATE TABLE revisions(
 id TEXT PRIMARY KEY NOT NULL, assessment_id TEXT NOT NULL REFERENCES assessments,
 version INTEGER NOT NULL CHECK(version>0), title TEXT NOT NULL, statement TEXT NOT NULL,
 format TEXT NOT NULL CHECK(format IN('TEXT','HTML')), approved_at INTEGER,
 UNIQUE(assessment_id,version)
);
CREATE TABLE languages(
 revision_id TEXT NOT NULL REFERENCES revisions, language TEXT NOT NULL CHECK(language IN('cpp','python')),
 runtime TEXT NOT NULL, template TEXT NOT NULL, editable_lines TEXT NOT NULL CHECK(json_valid(editable_lines)),
 PRIMARY KEY(revision_id,language)
);
CREATE TABLE criteria(
 revision_id TEXT NOT NULL REFERENCES revisions, criterion_key TEXT NOT NULL,
 description TEXT NOT NULL, max_cents INTEGER NOT NULL CHECK(max_cents BETWEEN 1 AND 1000),
 ordinal INTEGER NOT NULL, PRIMARY KEY(revision_id,criterion_key), UNIQUE(revision_id,ordinal)
);
CREATE TABLE tests(
 id TEXT PRIMARY KEY NOT NULL, revision_id TEXT NOT NULL REFERENCES revisions,
 ordinal INTEGER NOT NULL, visibility TEXT NOT NULL CHECK(visibility IN('PUBLIC','HIDDEN')),
 input TEXT NOT NULL, expected_output TEXT NOT NULL, origin TEXT NOT NULL,
 verified INTEGER NOT NULL CHECK(verified IN(0,1)), selected INTEGER NOT NULL DEFAULT 0 CHECK(selected IN(0,1)),
 CHECK(selected=0 OR verified=1), UNIQUE(revision_id,ordinal), UNIQUE(revision_id,input)
);
CREATE TABLE deliveries(
 id TEXT PRIMARY KEY NOT NULL, class_id TEXT NOT NULL REFERENCES classes,
 revision_id TEXT NOT NULL REFERENCES revisions, opens_at INTEGER NOT NULL, deadline_at INTEGER NOT NULL,
 mode TEXT NOT NULL CHECK(mode IN('AUTO','MANUAL')),
 status TEXT NOT NULL CHECK(status IN('SCHEDULED','OPEN','CLOSED','GRADING','COMPLETED')),
 revision INTEGER NOT NULL DEFAULT 0, closed_at INTEGER, CHECK(opens_at<deadline_at),
 UNIQUE(id,revision_id)
);
CREATE INDEX due ON deliveries(status,deadline_at);
CREATE INDEX class_schedule ON deliveries(class_id,opens_at);
CREATE TABLE recipients(
 delivery_id TEXT NOT NULL REFERENCES deliveries, student_id TEXT NOT NULL REFERENCES demo_users,
 origin TEXT NOT NULL CHECK(origin IN('CLASS','DIRECT','BOTH')), PRIMARY KEY(delivery_id,student_id)
);
CREATE INDEX recipient_lookup ON recipients(student_id,delivery_id);
CREATE TABLE runs(
 id TEXT PRIMARY KEY NOT NULL, delivery_id TEXT NOT NULL, student_id TEXT NOT NULL,
 revision_id TEXT NOT NULL, language TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN('RUN_CODE','RUN_TEST')),
 source_code TEXT, input TEXT, expires_at INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN('PROCESSING','DONE','FAILED')),
 output TEXT, passed INTEGER, total INTEGER,
 CHECK((mode='RUN_TEST' AND input IS NULL AND output IS NULL) OR (mode='RUN_CODE' AND passed IS NULL AND total IS NULL)),
 FOREIGN KEY(delivery_id,student_id) REFERENCES recipients,
 FOREIGN KEY(delivery_id,revision_id) REFERENCES deliveries(id,revision_id),
 FOREIGN KEY(revision_id,language) REFERENCES languages
);
CREATE INDEX run_expiry ON runs(expires_at);
CREATE TABLE submissions(
 id TEXT PRIMARY KEY NOT NULL, delivery_id TEXT NOT NULL, student_id TEXT NOT NULL,
 revision_id TEXT NOT NULL, language TEXT NOT NULL, source_code TEXT NOT NULL,
 source_sha256 TEXT NOT NULL CHECK(length(source_sha256)=64), accepted_at INTEGER NOT NULL,
 FOREIGN KEY(delivery_id,student_id) REFERENCES recipients,
 FOREIGN KEY(delivery_id,revision_id) REFERENCES deliveries(id,revision_id),
 FOREIGN KEY(revision_id,language) REFERENCES languages,
 UNIQUE(delivery_id,student_id), UNIQUE(id,delivery_id,language)
);
CREATE TABLE batches(
 id TEXT PRIMARY KEY NOT NULL, delivery_id TEXT NOT NULL UNIQUE REFERENCES deliveries,
 reason TEXT NOT NULL CHECK(reason IN('AUTO','GRADE_NOW')), closed_at INTEGER NOT NULL,
 snapshot_hash TEXT NOT NULL, accepted_count INTEGER NOT NULL CHECK(accepted_count>0),
 UNIQUE(id,delivery_id)
);
CREATE TABLE scans(
 batch_id TEXT NOT NULL REFERENCES batches, language TEXT NOT NULL CHECK(language IN('cpp','python')),
 provider TEXT NOT NULL, external_id TEXT, availability TEXT NOT NULL
 CHECK(availability IN('WAITING','AVAILABLE','PARTIAL','UNAVAILABLE')), reason TEXT,
 CHECK((availability='UNAVAILABLE' AND reason IS NOT NULL AND reason IN('NO_PEER','PROVIDER_ERROR'))
    OR (availability<>'UNAVAILABLE' AND reason IS NULL)), PRIMARY KEY(batch_id,language)
);
CREATE TABLE frozen(
 submission_id TEXT NOT NULL PRIMARY KEY, delivery_id TEXT NOT NULL, language TEXT NOT NULL,
 batch_id TEXT NOT NULL, source_sha256 TEXT NOT NULL, UNIQUE(batch_id,language,submission_id),
 FOREIGN KEY(batch_id,language) REFERENCES scans,
 FOREIGN KEY(batch_id,delivery_id) REFERENCES batches(id,delivery_id),
 FOREIGN KEY(submission_id,delivery_id,language) REFERENCES submissions(id,delivery_id,language)
);
CREATE TABLE pairs(
 batch_id TEXT NOT NULL, language TEXT NOT NULL, left_id TEXT NOT NULL, right_id TEXT NOT NULL,
 percent_bp INTEGER NOT NULL CHECK(percent_bp BETWEEN 0 AND 10000),
 left_lines TEXT NOT NULL CHECK(json_valid(left_lines)), right_lines TEXT NOT NULL CHECK(json_valid(right_lines)),
 CHECK(left_id<right_id), PRIMARY KEY(batch_id,language,left_id,right_id),
 FOREIGN KEY(batch_id,language,left_id) REFERENCES frozen(batch_id,language,submission_id),
 FOREIGN KEY(batch_id,language,right_id) REFERENCES frozen(batch_id,language,submission_id)
);
CREATE INDEX pair_right ON pairs(batch_id,language,right_id);
CREATE TABLE jobs(
 id TEXT PRIMARY KEY NOT NULL, job_key TEXT NOT NULL, generation INTEGER NOT NULL CHECK(generation>0),
 stage TEXT NOT NULL CHECK(stage IN('TEST_GEN','RUN','JUDGE','STATIC','SIMILARITY','ASSESS','VIVA')),
 revision_id TEXT REFERENCES revisions, run_id TEXT REFERENCES runs, submission_id TEXT REFERENCES submissions,
 batch_id TEXT, language TEXT,
 state TEXT NOT NULL CHECK(state IN('QUEUED','RUNNING','SUCCEEDED','FAILED','BLOCKED')),
 available_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL CHECK(max_attempts>0),
 fence INTEGER NOT NULL DEFAULT 0, lease_until INTEGER, lease_owner TEXT,
 error_code TEXT CHECK(error_code IS NULL OR error_code IN('JUDGE_TIMEOUT','JUDGE_UNAVAILABLE','STATIC_TIMEOUT','SIMILARITY_PROVIDER_ERROR','AI_RATE_LIMIT','FREE_TIER_UNVERIFIED','AI_OUTCOME_UNKNOWN','SYNTHETIC_SAMPLE_REQUIRED','LEASE_EXPIRED','INVALID_EVIDENCE','WORKER_STORAGE_UNAVAILABLE','WORKER_ERROR')),
 result_hash TEXT, provider TEXT, evidence_json TEXT CHECK(json_valid(evidence_json)),
 FOREIGN KEY(batch_id,language) REFERENCES scans, UNIQUE(job_key,generation), CHECK(attempts BETWEEN 0 AND max_attempts),
 CHECK((state='RUNNING')=(lease_until IS NOT NULL)),
 CHECK((state='RUNNING')=(lease_owner IS NOT NULL)),
 CHECK(lease_owner IS NULL OR length(trim(lease_owner)) BETWEEN 1 AND 128),
 CHECK(state NOT IN ('RUNNING','SUCCEEDED') OR error_code IS NULL),
 CHECK(state NOT IN ('BLOCKED','FAILED') OR error_code IS NOT NULL),
 CHECK(state<>'QUEUED' OR error_code IS NULL OR (attempts<max_attempts AND error_code IN
 ('JUDGE_TIMEOUT','JUDGE_UNAVAILABLE','STATIC_TIMEOUT','SIMILARITY_PROVIDER_ERROR','AI_RATE_LIMIT','LEASE_EXPIRED','WORKER_STORAGE_UNAVAILABLE'))),
 CHECK((revision_id IS NOT NULL)=(stage='TEST_GEN') AND (run_id IS NOT NULL)=(stage='RUN')
 AND (submission_id IS NOT NULL)=(stage IN('JUDGE','STATIC','ASSESS','VIVA'))
 AND (batch_id IS NOT NULL)=(stage='SIMILARITY') AND (language IS NOT NULL)=(stage='SIMILARITY'))
);
CREATE INDEX ready_jobs ON jobs(state,available_at);
CREATE INDEX expired_jobs ON jobs(state,lease_until);
CREATE INDEX submission_jobs ON jobs(submission_id,stage,generation);
CREATE TABLE evaluations(
 submission_id TEXT PRIMARY KEY NOT NULL REFERENCES frozen(submission_id),
 revision INTEGER NOT NULL DEFAULT 0, proposed_cents INTEGER NOT NULL CHECK(proposed_cents BETWEEN 0 AND 1000),
 risk TEXT CHECK(risk IN('low','medium','high')), ai_feedback TEXT NOT NULL,
 breakdown_json TEXT NOT NULL CHECK(json_valid(breakdown_json)), evidence_hash TEXT NOT NULL,
 ready INTEGER NOT NULL CHECK(ready IN(0,1)), held INTEGER NOT NULL DEFAULT 0 CHECK(held IN(0,1))
);
CREATE TABLE viva(
 submission_id TEXT NOT NULL REFERENCES evaluations, ordinal INTEGER NOT NULL CHECK(ordinal BETWEEN 1 AND 3),
 question TEXT NOT NULL, expected_answer TEXT NOT NULL, evidence_lines TEXT NOT NULL CHECK(json_valid(evidence_lines)),
 PRIMARY KEY(submission_id,ordinal)
);
CREATE TABLE decisions(
 submission_id TEXT NOT NULL REFERENCES evaluations, actor_id TEXT REFERENCES demo_users,
 revision INTEGER NOT NULL, decision TEXT NOT NULL CHECK(decision IN('AUTO','KEEP','ADJUST','REVOKE')),
 final_cents INTEGER CHECK(final_cents BETWEEN 0 AND 1000), teacher_feedback TEXT,
 private_reason TEXT, viva_confirmed INTEGER NOT NULL CHECK(viva_confirmed IN(0,1)),
 published_at INTEGER NOT NULL, PRIMARY KEY(submission_id,revision),
 CHECK((actor_id IS NULL)=(decision='AUTO')),
 CHECK((final_cents IS NULL)=(decision='REVOKE')),
 CHECK(decision IN('KEEP','AUTO') OR length(trim(coalesce(private_reason,'')))>0)
);
CREATE VIEW current_publications AS
 SELECT p.submission_id,p.revision,p.final_cents,p.teacher_feedback,p.published_at,p.decision
 FROM decisions p WHERE p.decision<>'REVOKE' AND NOT EXISTS(
 SELECT 1 FROM decisions newer WHERE newer.submission_id=p.submission_id AND newer.revision>p.revision);
CREATE VIEW auto_eligible AS
 SELECT e.submission_id,e.revision,e.proposed_cents,d.deadline_at
 FROM evaluations e JOIN frozen f USING(submission_id)
 JOIN deliveries d ON d.id=f.delivery_id
 JOIN scans s ON s.batch_id=f.batch_id AND s.language=f.language
 WHERE e.ready=1 AND e.held=0 AND e.risk='low' AND s.availability='AVAILABLE'
 AND d.status IN('GRADING','COMPLETED')
 AND EXISTS(SELECT 1 FROM frozen peer WHERE peer.batch_id=f.batch_id AND peer.language=f.language AND peer.submission_id<>f.submission_id)
 AND NOT EXISTS(SELECT 1 FROM decisions p WHERE p.submission_id=e.submission_id)
 AND (SELECT count(DISTINCT stage) FROM jobs j WHERE j.submission_id=e.submission_id
 AND j.stage IN('JUDGE','STATIC','ASSESS') AND j.state='SUCCEEDED' AND j.error_code IS NULL
 AND length(j.result_hash)=64 AND j.generation=(SELECT max(j2.generation) FROM jobs j2
 WHERE j2.submission_id=j.submission_id AND j2.stage=j.stage))=3;
CREATE VIEW waiting_deadline AS
 SELECT submission_id FROM auto_eligible WHERE deadline_at>unixepoch();
CREATE VIEW publication_candidates AS
 SELECT submission_id,revision,proposed_cents FROM auto_eligible WHERE deadline_at<=unixepoch();
CREATE TABLE events(
 id TEXT PRIMARY KEY NOT NULL, actor_id TEXT REFERENCES demo_users, resource_id TEXT NOT NULL,
 action TEXT NOT NULL, occurred_at INTEGER NOT NULL, request_id TEXT NOT NULL
);
CREATE INDEX history ON events(resource_id,occurred_at);
CREATE TABLE requests(
 actor_id TEXT NOT NULL REFERENCES demo_users, method_path TEXT NOT NULL, idem_key TEXT NOT NULL,
 body_hash TEXT NOT NULL, resource_id TEXT NOT NULL, http_status INTEGER NOT NULL, created_at INTEGER NOT NULL,
 PRIMARY KEY(actor_id,method_path,idem_key)
);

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
