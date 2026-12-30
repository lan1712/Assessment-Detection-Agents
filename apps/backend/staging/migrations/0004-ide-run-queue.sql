ALTER TABLE runs ADD COLUMN ide_queued_at INTEGER;
ALTER TABLE runs ADD COLUMN ide_started_at INTEGER;
ALTER TABLE runs ADD COLUMN ide_check_after INTEGER;
ALTER TABLE runs ADD COLUMN ide_released_at INTEGER;

CREATE UNIQUE INDEX ide_one_active_run_per_student ON runs(student_id)
WHERE ide_queued_at IS NOT NULL AND
  (state='PROCESSING' OR (ide_started_at IS NOT NULL AND ide_released_at IS NULL));

CREATE INDEX ide_pending_runs ON runs(ide_started_at, ide_queued_at)
WHERE ide_queued_at IS NOT NULL AND state='PROCESSING';

CREATE INDEX ide_held_boxes ON runs(ide_check_after, ide_started_at)
WHERE ide_queued_at IS NOT NULL AND ide_started_at IS NOT NULL AND ide_released_at IS NULL;

-- The receipt can expire while the Judge may still own a box.
CREATE TRIGGER ide_preserve_unreleased_run BEFORE DELETE ON runs
WHEN OLD.ide_queued_at IS NOT NULL AND OLD.ide_started_at IS NOT NULL AND OLD.ide_released_at IS NULL
BEGIN SELECT RAISE(IGNORE); END;
