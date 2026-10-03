-- Migration 002: multi-university foundation, onboarding, email verification,
-- and personal (student-owned) academics.
-- ADDITIVE ONLY: every statement is IF NOT EXISTS / nullable-with-default so the
-- existing demo environment keeps working untouched.

-- ─────────────────────────── Universities ───────────────────────────

CREATE TABLE IF NOT EXISTS universities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  short_name TEXT,
  country TEXT,
  city TEXT,
  website TEXT,
  logo_url TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'demo', 'community')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────── Programs ───────────────────────────
-- Programs are community-suggested entries (is_official = false) unless an admin
-- marks them otherwise. The platform never claims official university integration.

CREATE TABLE IF NOT EXISTS programs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  university_id UUID NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT,
  degree_type TEXT,
  is_official BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (university_id, name)
);

CREATE INDEX IF NOT EXISTS idx_programs_university ON programs(university_id);

-- ─────────────────────────── University scoping on existing tables ───────────────────────────

ALTER TABLE departments ADD COLUMN IF NOT EXISTS university_id UUID REFERENCES universities(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_departments_university ON departments(university_id);

ALTER TABLE academic_sessions ADD COLUMN IF NOT EXISTS university_id UUID REFERENCES universities(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_academic_sessions_university ON academic_sessions(university_id);

ALTER TABLE courses ADD COLUMN IF NOT EXISTS university_id UUID REFERENCES universities(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_courses_university ON courses(university_id);

-- ─────────────────────────── Personal (student-owned) courses ───────────────────────────
-- A personal course belongs to one student (owner_id), has no instructor and no
-- session, and is auto-enrolled so every existing enrollment-scoped read path
-- (assignments, exams, attendance, grades, dashboard) works unchanged.

ALTER TABLE courses ADD COLUMN IF NOT EXISTS is_personal BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE courses ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES users(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_courses_owner ON courses(owner_id);

-- ─────────────────────────── Users: university + onboarding + verification + profile ───────────────────────────

ALTER TABLE users ADD COLUMN IF NOT EXISTS university_id UUID REFERENCES universities(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS timezone TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_study_hours TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_path TEXT;
CREATE INDEX IF NOT EXISTS idx_users_university ON users(university_id);

ALTER TABLE students ADD COLUMN IF NOT EXISTS program_id UUID REFERENCES programs(id) ON DELETE SET NULL;
ALTER TABLE students ADD COLUMN IF NOT EXISTS batch TEXT;
ALTER TABLE students ADD COLUMN IF NOT EXISTS current_semester TEXT;

-- ─────────────────────────── Email verification tokens ───────────────────────────
-- Only SHA-256 hashes are stored. Tokens are single-use and expire.

CREATE TABLE IF NOT EXISTS verification_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_verification_tokens_user ON verification_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_verification_tokens_hash ON verification_tokens(token_hash);

-- ─────────────────────────── Backfill: demo university owns existing demo data ───────────────────────────
-- Existing seed data (departments, courses, sessions, users) is moved under an
-- explicitly-marked demo university so demo and real data stay separated.

INSERT INTO universities (name, short_name, country, city, status)
SELECT 'Demo University', 'DEMO', '—', '—', 'demo'
WHERE NOT EXISTS (SELECT 1 FROM universities WHERE name = 'Demo University');

UPDATE departments SET university_id = (SELECT id FROM universities WHERE name = 'Demo University')
WHERE university_id IS NULL;

UPDATE academic_sessions SET university_id = (SELECT id FROM universities WHERE name = 'Demo University')
WHERE university_id IS NULL;

UPDATE courses SET university_id = (SELECT id FROM universities WHERE name = 'Demo University')
WHERE university_id IS NULL;

UPDATE users SET university_id = (SELECT id FROM universities WHERE name = 'Demo University')
WHERE university_id IS NULL;

-- ─────────────────────────── First supported university ───────────────────────────
-- Directory-level facts only (name/country/city). No policies, catalogs,
-- student records or integrations are claimed. Programs are community-suggested
-- (is_official = false) until verified.

INSERT INTO universities (name, short_name, country, city, status)
SELECT 'Independent University, Bangladesh', 'IUB', 'Bangladesh', 'Dhaka', 'active'
WHERE NOT EXISTS (SELECT 1 FROM universities WHERE name = 'Independent University, Bangladesh');

INSERT INTO programs (university_id, name, degree_type, is_official)
SELECT u.id, v.name, v.degree_type, false
FROM universities u
CROSS JOIN (VALUES
  ('BSc in Computer Science and Engineering (community-suggested)', 'BSc'),
  ('BSc in Electrical and Electronic Engineering (community-suggested)', 'BSc'),
  ('BBA (community-suggested)', 'BBA'),
  ('MBA (community-suggested)', 'MBA')
) AS v(name, degree_type)
WHERE u.name = 'Independent University, Bangladesh'
  AND NOT EXISTS (
    SELECT 1 FROM programs p WHERE p.university_id = u.id AND p.name = v.name
  );
