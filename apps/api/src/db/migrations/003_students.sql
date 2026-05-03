-- Migration 003: Students and subscriptions

-- Subscriptions reference students; students reference subscriptions.
-- We create subscriptions first with a nullable student_id, then add the FK.

CREATE TABLE subscriptions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID,                                    -- FK added after students table
  plan_type       TEXT NOT NULL CHECK (plan_type IN ('monthly', 'semester')),
  stripe_sub_id   TEXT UNIQUE,
  status          TEXT NOT NULL CHECK (status IN ('active', 'grace', 'restricted', 'cancelled')),
  started_at      TIMESTAMPTZ NOT NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_subscriptions_student_id ON subscriptions (student_id);
CREATE INDEX idx_subscriptions_status ON subscriptions (status);
CREATE INDEX idx_subscriptions_expires_at ON subscriptions (expires_at);

CREATE TABLE students (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email            TEXT UNIQUE NOT NULL,
  password_hash    TEXT,                                   -- null for SSO-only accounts
  institution_id   UUID REFERENCES institutions(id) ON DELETE SET NULL,
  subscription_id  UUID REFERENCES subscriptions(id) ON DELETE SET NULL,
  green_mode       BOOLEAN NOT NULL DEFAULT FALSE,
  region_code      TEXT,                                   -- for Grid Carbon Intensity lookup
  onboarding_done  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at       TIMESTAMPTZ                             -- soft delete; hard delete within 30 days
);

CREATE INDEX idx_students_email ON students (email);
CREATE INDEX idx_students_institution_id ON students (institution_id);
CREATE INDEX idx_students_deleted_at ON students (deleted_at) WHERE deleted_at IS NOT NULL;

-- Now add the FK from subscriptions back to students
ALTER TABLE subscriptions
  ADD CONSTRAINT fk_subscriptions_student_id
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
