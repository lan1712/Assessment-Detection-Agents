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
