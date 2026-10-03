-- Migration 003: allow the 'mine' (My Academic Assistant) conversation mode,
-- and add the programs.department_id column referenced by the program APIs.

ALTER TABLE conversations DROP CONSTRAINT IF EXISTS conversations_mode_check;
ALTER TABLE conversations ADD CONSTRAINT conversations_mode_check
  CHECK (mode IN ('general', 'course', 'study', 'mine'));

ALTER TABLE programs ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES departments(id) ON DELETE SET NULL;

