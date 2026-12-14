-- REVIEW ONLY: fresh empty MySQL 8.4 candidate. NOT a production migration; no DROP/DELETE/seed.
-- Run only in an approved disposable empty database after owner review.
-- All timestamps explicit UTC by application. Collation choice utf8mb4_bin pending username review.
SET time_zone = '+00:00';

CREATE TABLE `users` (
  `id` VARCHAR(36) NOT NULL,
  `username` VARCHAR(80) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `display_name` VARCHAR(160) NOT NULL,
  `role` ENUM('STUDENT','LECTURER') NOT NULL,
  `student_code` VARCHAR(64) NULL,
  `is_active` BOOL NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_1` (`username`),
  UNIQUE KEY `uq_users_2` (`student_code`),
  CONSTRAINT `ck_users_1` CHECK ((role <> 'STUDENT' OR student_code IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `assignments` (
  `id` VARCHAR(36) NOT NULL,
  `lecturer_id` VARCHAR(36) NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `statement` TEXT NOT NULL,
  `language` ENUM('cpp','python') NOT NULL,
  `template_code` LONGTEXT NOT NULL DEFAULT (''),
  `deadline_at` DATETIME(3) NULL,
  `status` ENUM('DRAFT','OPEN','CLOSED','GRADING','COMPLETED') NOT NULL,
  `join_code_hash` CHAR(64) NULL,
  `opened_at` DATETIME(3) NULL,
  `closed_at` DATETIME(3) NULL,
  `close_reason` ENUM('MANUAL','DEADLINE') NULL,
  `created_at` DATETIME(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  `creation_key` CHAR(36) NULL,
  `creation_payload_sha256` CHAR(64) NULL,
  `assessment_profile_json` JSON NULL,
  `assessment_profile_sha256` CHAR(64) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_assignments_1` (`join_code_hash`),
  UNIQUE KEY `uq_assignments_2` (`lecturer_id`,`creation_key`),
  KEY `ix_assignments_1` (`lecturer_id`,`status`),
  KEY `ix_assignments_2` (`status`,`deadline_at`),
  CONSTRAINT `ck_assignments_1` CHECK ((creation_key IS NULL) = (creation_payload_sha256 IS NULL)),
  CONSTRAINT `ck_assignments_2` CHECK ((assessment_profile_json IS NULL) = (assessment_profile_sha256 IS NULL))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `assignment_members` (
  `id` VARCHAR(36) NOT NULL,
  `assignment_id` VARCHAR(36) NOT NULL,
  `student_id` VARCHAR(36) NOT NULL,
  `joined_at` DATETIME(3) NOT NULL,
  `added_by` VARCHAR(36) NOT NULL,
  `join_method` ENUM('JOIN_CODE','LECTURER') NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_assignment_members_1` (`assignment_id`,`student_id`),
  KEY `ix_assignment_members_1` (`student_id`,`joined_at`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `test_cases` (
  `id` VARCHAR(36) NOT NULL,
  `assignment_id` VARCHAR(36) NOT NULL,
  `ordinal` INT NOT NULL,
  `input_text` LONGTEXT NOT NULL,
  `expected_output` LONGTEXT NOT NULL,
  `is_public` BOOL NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_test_cases_1` (`assignment_id`,`ordinal`),
  CONSTRAINT `ck_test_cases_1` CHECK (ordinal >= 1)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `rubrics` (
  `id` VARCHAR(36) NOT NULL,
  `assignment_id` VARCHAR(36) NOT NULL,
  `version` INT NOT NULL,
  `total_max` DECIMAL(5,2) NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_rubrics_1` (`assignment_id`),
  CONSTRAINT `ck_rubrics_1` CHECK (total_max = 10.00),
  CONSTRAINT `ck_rubrics_2` CHECK (version >= 1)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `rubric_criteria` (
  `id` VARCHAR(36) NOT NULL,
  `rubric_id` VARCHAR(36) NOT NULL,
  `criterion_key` VARCHAR(64) NOT NULL,
  `label` VARCHAR(160) NOT NULL,
  `description` TEXT NOT NULL,
  `max_score` DECIMAL(5,2) NOT NULL,
  `ordinal` INT NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_rubric_criteria_1` (`rubric_id`,`criterion_key`),
  UNIQUE KEY `uq_rubric_criteria_2` (`rubric_id`,`ordinal`),
  CONSTRAINT `ck_rubric_criteria_1` CHECK (max_score > 0 AND max_score <= 10),
  CONSTRAINT `ck_rubric_criteria_2` CHECK (ordinal >= 1)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `submissions` (
  `id` VARCHAR(36) NOT NULL,
  `assignment_id` VARCHAR(36) NOT NULL,
  `student_id` VARCHAR(36) NOT NULL,
  `uploaded_by` VARCHAR(36) NOT NULL,
  `upload_mode` ENUM('SELF','LECTURER') NOT NULL,
  `original_filename` VARCHAR(255) NOT NULL,
  `language` ENUM('cpp','python') NOT NULL,
  `source_code` LONGTEXT NOT NULL,
  `source_sha256` CHAR(64) NOT NULL,
  `byte_size` INT UNSIGNED NOT NULL,
  `accepted_at` DATETIME(3) NOT NULL,
  `assessment_blocker_json` JSON NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_submissions_1` (`assignment_id`,`student_id`),
  KEY `ix_submissions_1` (`student_id`,`accepted_at`),
  CONSTRAINT `ck_submissions_1` CHECK (byte_size BETWEEN 1 AND 262144),
  CONSTRAINT `ck_submissions_2` CHECK (upload_mode <> 'SELF' OR uploaded_by = student_id)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `sandbox_results` (
  `id` VARCHAR(36) NOT NULL,
  `submission_id` VARCHAR(36) NOT NULL,
  `source_sha256` CHAR(64) NOT NULL,
  `verdict` ENUM('AC','WA','TLE','MLE','CE','RE','OLE') NOT NULL,
  `passed_count` INT NOT NULL,
  `total_count` INT NOT NULL,
  `runtime_ms` BIGINT NULL,
  `memory_kib` BIGINT NULL,
  `compile_diagnostic` TEXT NULL,
  `limits_json` JSON NOT NULL,
  `judge_version` VARCHAR(100) NOT NULL,
  `test_set_hash` CHAR(64) NOT NULL,
  `completed_at` DATETIME(3) NOT NULL,
  `correctness_score` DECIMAL(5,2) NOT NULL,
  `passed_weight` DECIMAL(5,2) NOT NULL,
  `total_weight` DECIMAL(5,2) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_sandbox_results_1` (`submission_id`),
  CONSTRAINT `ck_sandbox_results_1` CHECK (total_count BETWEEN 1 AND 30),
  CONSTRAINT `ck_sandbox_results_2` CHECK (passed_count BETWEEN 0 AND total_count),
  CONSTRAINT `ck_sandbox_results_3` CHECK (passed_weight = passed_count AND total_weight = total_count),
  CONSTRAINT `ck_sandbox_results_4` CHECK (correctness_score BETWEEN 0 AND 10),
  CONSTRAINT `ck_sandbox_results_5` CHECK (verdict <> 'CE' OR (passed_count = 0 AND correctness_score = 0))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `sandbox_test_results` (
  `id` VARCHAR(36) NOT NULL,
  `sandbox_result_id` VARCHAR(36) NOT NULL,
  `test_case_id` VARCHAR(36) NOT NULL,
  `status` ENUM('AC','WA','TLE','MLE','RE','OLE','NOT_RUN') NOT NULL,
  `runtime_ms` BIGINT NULL,
  `memory_kib` BIGINT NULL,
  `actual_output_preview` TEXT NULL,
  `output_truncated` BOOL NOT NULL,
  `diagnostic` TEXT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_sandbox_test_results_1` (`sandbox_result_id`,`test_case_id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `code_metrics` (
  `id` VARCHAR(36) NOT NULL,
  `submission_id` VARCHAR(36) NOT NULL,
  `source_sha256` CHAR(64) NOT NULL,
  `analysis_version` VARCHAR(100) NOT NULL,
  `parse_status` ENUM('OK','PARTIAL') NOT NULL,
  `loc` INT NULL,
  `function_count` INT NULL,
  `max_loop_depth` INT NULL,
  `style_issues` JSON NOT NULL,
  `diagnostics` JSON NOT NULL,
  `completed_at` DATETIME(3) NOT NULL,
  `style_issues_truncated` BOOL NOT NULL,
  `diagnostics_truncated` BOOL NOT NULL,
  `analysis_metadata` JSON NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_code_metrics_1` (`submission_id`),
  CONSTRAINT `ck_code_metrics_1` CHECK (loc >= 0),
  CONSTRAINT `ck_code_metrics_2` CHECK (function_count >= 0),
  CONSTRAINT `ck_code_metrics_3` CHECK (max_loop_depth >= 0)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `scan_batches` (
  `id` VARCHAR(36) NOT NULL,
  `assignment_id` VARCHAR(36) NOT NULL,
  `snapshot_hash` CHAR(64) NOT NULL,
  `selected_attempt_id` VARCHAR(36) NULL,
  `member_count` INT NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  `provider_profile_json` JSON NOT NULL,
  `provider_profile_sha256` CHAR(64) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_scan_batches_1` (`assignment_id`),
  CONSTRAINT `ck_scan_batches_1` CHECK (member_count BETWEEN 0 AND 100)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `scan_members` (
  `id` VARCHAR(36) NOT NULL,
  `scan_batch_id` VARCHAR(36) NOT NULL,
  `submission_id` VARCHAR(36) NOT NULL,
  `source_sha256` CHAR(64) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_scan_members_1` (`scan_batch_id`,`submission_id`),
  UNIQUE KEY `uq_scan_members_2` (`submission_id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `scan_attempts` (
  `id` VARCHAR(36) NOT NULL,
  `scan_batch_id` VARCHAR(36) NOT NULL,
  `attempt_no` INT NOT NULL,
  `source_mode` ENUM('MOCK','LIVE') NOT NULL,
  `remote_scan_id` VARCHAR(255) NULL,
  `status` ENUM('PENDING','POST_UNKNOWN','PROCESSING','DONE','FAILED','TECHNICAL_FAILED') NOT NULL,
  `requested_at` DATETIME(3) NULL,
  `poll_deadline_at` DATETIME(3) NULL,
  `poll_error_count` INT NOT NULL DEFAULT 0,
  `completed_at` DATETIME(3) NULL,
  `error_code` VARCHAR(100) NULL,
  `error_message` TEXT NULL,
  `provider_endpoint_id` VARCHAR(160) NOT NULL,
  `recovery_json` JSON NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_scan_attempts_1` (`scan_batch_id`,`attempt_no`),
  UNIQUE KEY `uq_scan_attempts_2` (`provider_endpoint_id`,`source_mode`,`remote_scan_id`),
  CONSTRAINT `ck_scan_attempts_1` CHECK (attempt_no >= 1),
  CONSTRAINT `ck_scan_attempts_2` CHECK (poll_error_count >= 0)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `similarity_results` (
  `id` VARCHAR(36) NOT NULL,
  `scan_attempt_id` VARCHAR(36) NOT NULL,
  `scan_member_id` VARCHAR(36) NOT NULL,
  `max_similarity` DECIMAL(5,2) NOT NULL,
  `risk_level` ENUM('low','medium','high') NOT NULL,
  `matched_submission_id` VARCHAR(36) NULL,
  `matched_lines` JSON NOT NULL,
  `ai_explanation` TEXT NULL,
  `report_url` TEXT NOT NULL,
  `raw_result` JSON NOT NULL,
  `received_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_similarity_results_1` (`scan_attempt_id`,`scan_member_id`),
  CONSTRAINT `ck_similarity_results_1` CHECK (max_similarity BETWEEN 0 AND 100),
  CONSTRAINT `ck_similarity_results_2` CHECK (matched_submission_id IS NOT NULL OR (max_similarity = 0 AND JSON_LENGTH(matched_lines) = 0)),
  CONSTRAINT `ck_similarity_results_3` CHECK (risk_level <> 'high' OR (matched_submission_id IS NOT NULL AND JSON_LENGTH(matched_lines)>0))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `prompt_versions` (
  `id` VARCHAR(36) NOT NULL,
  `version_label` VARCHAR(32) NOT NULL,
  `content_hash` CHAR(64) NOT NULL,
  `git_ref` VARCHAR(100) NOT NULL,
  `prompt_content` LONGTEXT NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_prompt_versions_1` (`version_label`,`content_hash`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `evaluations` (
  `id` VARCHAR(36) NOT NULL,
  `run_key` VARCHAR(200) NOT NULL,
  `evaluation_type` ENUM('OFFICIAL','RESEARCH') NOT NULL,
  `submission_id` VARCHAR(36) NULL,
  `official_submission_id` VARCHAR(36) NULL,
  `experiment_method` ENUM('A','B','C') NULL,
  `sample_id` VARCHAR(160) NULL,
  `replicate_no` INT NULL,
  `research_input` JSON NULL,
  `sandbox_result_id` VARCHAR(36) NULL,
  `code_metrics_id` VARCHAR(36) NULL,
  `similarity_result_id` VARCHAR(36) NULL,
  `rubric_id` VARCHAR(36) NULL,
  `prompt_version_id` VARCHAR(36) NOT NULL,
  `evidence_hash` CHAR(64) NOT NULL,
  `assessment_job_id` VARCHAR(36) NULL,
  `provider` VARCHAR(40) NOT NULL,
  `model_id` VARCHAR(160) NOT NULL,
  `model_config` JSON NOT NULL,
  `ai_score` DECIMAL(5,2) NOT NULL,
  `feedback_for_student` TEXT NOT NULL,
  `plagiarism_flag` BOOL NULL,
  `validation_meta` JSON NOT NULL,
  `publication_status` ENUM('UNPUBLISHED','PENDING_REVIEW','PUBLISHED') NOT NULL,
  `final_score` DECIMAL(5,2) NULL,
  `validated_at` DATETIME(3) NOT NULL,
  `published_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_evaluations_1` (`run_key`),
  UNIQUE KEY `uq_evaluations_2` (`official_submission_id`),
  UNIQUE KEY `uq_evaluations_3` (`assessment_job_id`),
  KEY `ix_evaluations_1` (`submission_id`,`evaluation_type`),
  KEY `ix_evaluations_2` (`evaluation_type`,`publication_status`,`published_at`),
  CONSTRAINT `ck_evaluations_1` CHECK (ai_score BETWEEN 0 AND 10),
  CONSTRAINT `ck_evaluations_2` CHECK (final_score BETWEEN 0 AND 10),
  CONSTRAINT `ck_evaluations_3` CHECK ((evaluation_type = 'OFFICIAL' AND submission_id IS NOT NULL AND official_submission_id IS NOT NULL AND official_submission_id = submission_id AND assessment_job_id IS NOT NULL AND sandbox_result_id IS NOT NULL AND code_metrics_id IS NOT NULL AND similarity_result_id IS NOT NULL AND rubric_id IS NOT NULL AND experiment_method IS NULL) OR (evaluation_type = 'RESEARCH' AND official_submission_id IS NULL AND assessment_job_id IS NULL AND experiment_method IS NOT NULL AND sample_id IS NOT NULL AND replicate_no IS NOT NULL AND research_input IS NOT NULL AND publication_status = 'UNPUBLISHED' AND final_score IS NULL AND published_at IS NULL)),
  CONSTRAINT `ck_evaluations_4` CHECK ((publication_status = 'PUBLISHED' AND final_score IS NOT NULL AND published_at IS NOT NULL) OR (publication_status <> 'PUBLISHED' AND final_score IS NULL AND published_at IS NULL))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `criterion_scores` (
  `id` VARCHAR(36) NOT NULL,
  `evaluation_id` VARCHAR(36) NOT NULL,
  `rubric_criterion_id` VARCHAR(36) NULL,
  `criterion_key` VARCHAR(64) NOT NULL,
  `score` DECIMAL(5,2) NOT NULL,
  `reasoning` TEXT NOT NULL,
  `scoring_source` ENUM('DETERMINISTIC','AI') NOT NULL,
  `evidence_refs` JSON NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_criterion_scores_1` (`evaluation_id`,`criterion_key`),
  CONSTRAINT `ck_criterion_scores_1` CHECK (score BETWEEN 0 AND 10)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `viva_questions` (
  `id` VARCHAR(36) NOT NULL,
  `evaluation_id` VARCHAR(36) NOT NULL,
  `ordinal` INT NOT NULL,
  `question` TEXT NOT NULL,
  `expected_answer` TEXT NOT NULL,
  `evidence_lines` JSON NOT NULL,
  `question_type` ENUM('CODE_UNDERSTANDING','ALGORITHM_REASONING','BEHAVIOR_CHANGE') NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_viva_questions_1` (`evaluation_id`,`ordinal`),
  CONSTRAINT `ck_viva_questions_1` CHECK (ordinal BETWEEN 1 AND 3)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `review_events` (
  `id` VARCHAR(36) NOT NULL,
  `evaluation_id` VARCHAR(36) NOT NULL,
  `reviewed_by` VARCHAR(36) NOT NULL,
  `decision` ENUM('KEEP','ADJUST') NOT NULL,
  `ai_score_at_review` DECIMAL(5,2) NOT NULL,
  `final_score` DECIMAL(5,2) NOT NULL,
  `reason` TEXT NULL,
  `reviewed_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_review_events_1` (`evaluation_id`),
  CONSTRAINT `ck_review_events_1` CHECK ((decision='KEEP' AND final_score=ai_score_at_review) OR (decision='ADJUST' AND reason IS NOT NULL AND CHAR_LENGTH(TRIM(reason))>0)),
  CONSTRAINT `ck_review_events_2` CHECK (ai_score_at_review BETWEEN 0 AND 10),
  CONSTRAINT `ck_review_events_3` CHECK (final_score BETWEEN 0 AND 10)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `jobs` (
  `id` VARCHAR(36) NOT NULL,
  `job_key` VARCHAR(200) NOT NULL,
  `stage` ENUM('JUDGE','STATIC','SIMILARITY','ASSESS') NOT NULL,
  `submission_id` VARCHAR(36) NULL,
  `scan_batch_id` VARCHAR(36) NULL,
  `state` ENUM('PENDING_DISPATCH','QUEUED','RUNNING','SUCCEEDED','RETRY_WAIT','FAILED') NOT NULL,
  `generation` INT NOT NULL,
  `attempts_used` INT NOT NULL,
  `retry_budget` INT NOT NULL,
  `next_attempt_at` DATETIME(3) NULL,
  `lease_until` DATETIME(3) NULL,
  `lease_owner` VARCHAR(160) NULL,
  `input_snapshot_json` JSON NULL,
  `input_snapshot_sha256` CHAR(64) NULL,
  `fencing_token` BIGINT NOT NULL,
  `last_error_code` VARCHAR(100) NULL,
  `last_error_message` TEXT NULL,
  `attempt_log` JSON NOT NULL,
  `created_at` DATETIME(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  `budget_limit_json` JSON NULL,
  `budget_usage_json` JSON NULL,
  `budget_reserved_json` JSON NULL,
  `repair_rounds_used` INT NULL,
  `run_deadline_at` DATETIME(3) NULL,
  `execution_epoch` CHAR(36) NULL,
  `recovery_json` JSON NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_jobs_1` (`job_key`),
  KEY `ix_jobs_1` (`state`,`next_attempt_at`),
  KEY `ix_jobs_2` (`state`,`lease_until`),
  CONSTRAINT `ck_jobs_1` CHECK ((stage='SIMILARITY' AND scan_batch_id IS NOT NULL AND submission_id IS NULL) OR (stage<>'SIMILARITY' AND submission_id IS NOT NULL AND scan_batch_id IS NULL)),
  CONSTRAINT `ck_jobs_2` CHECK (generation BETWEEN 1 AND 2),
  CONSTRAINT `ck_jobs_3` CHECK (fencing_token >= 0),
  CONSTRAINT `ck_jobs_4` CHECK (attempts_used >= 0 AND retry_budget >= 0),
  CONSTRAINT `ck_jobs_5` CHECK (stage <> 'ASSESS' OR (input_snapshot_json IS NOT NULL AND input_snapshot_sha256 IS NOT NULL AND budget_limit_json IS NOT NULL AND budget_usage_json IS NOT NULL AND budget_reserved_json IS NOT NULL AND repair_rounds_used IS NOT NULL)),
  CONSTRAINT `ck_jobs_6` CHECK (repair_rounds_used BETWEEN 0 AND 2)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

ALTER TABLE `assignments` ADD CONSTRAINT `fk_assignments_lecturer_id` FOREIGN KEY (`lecturer_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `assignment_members` ADD CONSTRAINT `fk_assignment_members_assignment_id` FOREIGN KEY (`assignment_id`) REFERENCES `assignments` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `assignment_members` ADD CONSTRAINT `fk_assignment_members_student_id` FOREIGN KEY (`student_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `assignment_members` ADD CONSTRAINT `fk_assignment_members_added_by` FOREIGN KEY (`added_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `test_cases` ADD CONSTRAINT `fk_test_cases_assignment_id` FOREIGN KEY (`assignment_id`) REFERENCES `assignments` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `rubrics` ADD CONSTRAINT `fk_rubrics_assignment_id` FOREIGN KEY (`assignment_id`) REFERENCES `assignments` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `rubric_criteria` ADD CONSTRAINT `fk_rubric_criteria_rubric_id` FOREIGN KEY (`rubric_id`) REFERENCES `rubrics` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `submissions` ADD CONSTRAINT `fk_submissions_assignment_id` FOREIGN KEY (`assignment_id`) REFERENCES `assignments` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `submissions` ADD CONSTRAINT `fk_submissions_student_id` FOREIGN KEY (`student_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `submissions` ADD CONSTRAINT `fk_submissions_uploaded_by` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `sandbox_results` ADD CONSTRAINT `fk_sandbox_results_submission_id` FOREIGN KEY (`submission_id`) REFERENCES `submissions` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `sandbox_test_results` ADD CONSTRAINT `fk_sandbox_test_results_sandbox_result_id` FOREIGN KEY (`sandbox_result_id`) REFERENCES `sandbox_results` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `sandbox_test_results` ADD CONSTRAINT `fk_sandbox_test_results_test_case_id` FOREIGN KEY (`test_case_id`) REFERENCES `test_cases` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `code_metrics` ADD CONSTRAINT `fk_code_metrics_submission_id` FOREIGN KEY (`submission_id`) REFERENCES `submissions` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `scan_batches` ADD CONSTRAINT `fk_scan_batches_assignment_id` FOREIGN KEY (`assignment_id`) REFERENCES `assignments` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `scan_batches` ADD CONSTRAINT `fk_scan_batches_selected_attempt_id` FOREIGN KEY (`selected_attempt_id`) REFERENCES `scan_attempts` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `scan_members` ADD CONSTRAINT `fk_scan_members_scan_batch_id` FOREIGN KEY (`scan_batch_id`) REFERENCES `scan_batches` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `scan_members` ADD CONSTRAINT `fk_scan_members_submission_id` FOREIGN KEY (`submission_id`) REFERENCES `submissions` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `scan_attempts` ADD CONSTRAINT `fk_scan_attempts_scan_batch_id` FOREIGN KEY (`scan_batch_id`) REFERENCES `scan_batches` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `similarity_results` ADD CONSTRAINT `fk_similarity_results_scan_attempt_id` FOREIGN KEY (`scan_attempt_id`) REFERENCES `scan_attempts` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `similarity_results` ADD CONSTRAINT `fk_similarity_results_scan_member_id` FOREIGN KEY (`scan_member_id`) REFERENCES `scan_members` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `similarity_results` ADD CONSTRAINT `fk_similarity_results_matched_submission_id` FOREIGN KEY (`matched_submission_id`) REFERENCES `submissions` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `evaluations` ADD CONSTRAINT `fk_evaluations_submission_id` FOREIGN KEY (`submission_id`) REFERENCES `submissions` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `evaluations` ADD CONSTRAINT `fk_evaluations_official_submission_id` FOREIGN KEY (`official_submission_id`) REFERENCES `submissions` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `evaluations` ADD CONSTRAINT `fk_evaluations_sandbox_result_id` FOREIGN KEY (`sandbox_result_id`) REFERENCES `sandbox_results` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `evaluations` ADD CONSTRAINT `fk_evaluations_code_metrics_id` FOREIGN KEY (`code_metrics_id`) REFERENCES `code_metrics` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `evaluations` ADD CONSTRAINT `fk_evaluations_similarity_result_id` FOREIGN KEY (`similarity_result_id`) REFERENCES `similarity_results` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `evaluations` ADD CONSTRAINT `fk_evaluations_rubric_id` FOREIGN KEY (`rubric_id`) REFERENCES `rubrics` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `evaluations` ADD CONSTRAINT `fk_evaluations_prompt_version_id` FOREIGN KEY (`prompt_version_id`) REFERENCES `prompt_versions` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `evaluations` ADD CONSTRAINT `fk_evaluations_assessment_job_id` FOREIGN KEY (`assessment_job_id`) REFERENCES `jobs` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `criterion_scores` ADD CONSTRAINT `fk_criterion_scores_evaluation_id` FOREIGN KEY (`evaluation_id`) REFERENCES `evaluations` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `criterion_scores` ADD CONSTRAINT `fk_criterion_scores_rubric_criterion_id` FOREIGN KEY (`rubric_criterion_id`) REFERENCES `rubric_criteria` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `viva_questions` ADD CONSTRAINT `fk_viva_questions_evaluation_id` FOREIGN KEY (`evaluation_id`) REFERENCES `evaluations` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `review_events` ADD CONSTRAINT `fk_review_events_evaluation_id` FOREIGN KEY (`evaluation_id`) REFERENCES `evaluations` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `review_events` ADD CONSTRAINT `fk_review_events_reviewed_by` FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `jobs` ADD CONSTRAINT `fk_jobs_submission_id` FOREIGN KEY (`submission_id`) REFERENCES `submissions` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `jobs` ADD CONSTRAINT `fk_jobs_scan_batch_id` FOREIGN KEY (`scan_batch_id`) REFERENCES `scan_batches` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `submissions` ADD CONSTRAINT `fk_submissions_member` FOREIGN KEY (`assignment_id`,`student_id`) REFERENCES `assignment_members` (`assignment_id`,`student_id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
