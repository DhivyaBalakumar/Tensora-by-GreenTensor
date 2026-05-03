-- Migration 008: Colleges, departments, and College_Department_Profiles

CREATE TABLE colleges (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,
  institution_id  UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_colleges_institution_id ON colleges (institution_id);
CREATE UNIQUE INDEX idx_colleges_institution_name ON colleges (institution_id, name);

CREATE TABLE departments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  college_id  UUID NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_departments_college_id ON departments (college_id);
CREATE UNIQUE INDEX idx_departments_college_name ON departments (college_id, name);

CREATE TABLE college_department_profiles (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL,                           -- student or professor id
  user_role       TEXT NOT NULL CHECK (user_role IN ('student', 'professor')),
  institution_id  UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  college_id      UUID NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  department_id   UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, user_role)
);

CREATE INDEX idx_cdp_user_id ON college_department_profiles (user_id);
CREATE INDEX idx_cdp_institution_id ON college_department_profiles (institution_id);
CREATE INDEX idx_cdp_department_id ON college_department_profiles (department_id);

-- Professors table (separate from students)
CREATE TABLE professors (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email           TEXT UNIQUE NOT NULL,
  password_hash   TEXT NOT NULL,
  institution_id  UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  college_id      UUID NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  department_id   UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_professors_email ON professors (email);
CREATE INDEX idx_professors_institution_id ON professors (institution_id);
CREATE INDEX idx_professors_department_id ON professors (department_id);
