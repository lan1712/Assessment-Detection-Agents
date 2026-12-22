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
