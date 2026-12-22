INSERT INTO decisions(submission_id,actor_id,revision,decision,final_cents,teacher_feedback,private_reason,viva_confirmed,published_at)
SELECT submission_id,NULL,revision,'AUTO',proposed_cents,NULL,NULL,0,unixepoch()
FROM publication_candidates ORDER BY submission_id LIMIT 50;
