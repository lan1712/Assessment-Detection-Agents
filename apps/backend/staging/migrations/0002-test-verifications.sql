CREATE TABLE IF NOT EXISTS test_verifications (
  test_id TEXT PRIMARY KEY NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK(version >= 2),
  verified_by TEXT REFERENCES demo_users(id),
  verified_at TEXT,
  CHECK ((verified_by IS NULL) = (verified_at IS NULL))
);
