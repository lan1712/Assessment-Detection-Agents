ALTER TABLE runs ADD COLUMN ide_queued_at INTEGER;
ALTER TABLE runs ADD COLUMN ide_started_at INTEGER;
ALTER TABLE runs ADD COLUMN ide_check_after INTEGER;

CREATE UNIQUE INDEX ide_one_active_run_per_student ON runs(student_id)
WHERE ide_queued_at IS NOT NULL AND state='PROCESSING';

CREATE INDEX ide_pending_runs ON runs(ide_started_at, ide_queued_at)
WHERE ide_queued_at IS NOT NULL AND state='PROCESSING';
