-- Migration 007: Sustainability tracking tables

CREATE TABLE sustainability_sessions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id     UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  session_id     UUID,                                     -- study session reference (nullable for ad-hoc AI use)
  features_used  TEXT[] NOT NULL DEFAULT '{}',             -- e.g. ['rag_query','flashcard_gen']
  tokens_used    INTEGER NOT NULL CHECK (tokens_used >= 0),
  carbon_score   NUMERIC(10, 4) NOT NULL CHECK (carbon_score >= 0),   -- gCO2e
  water_score    NUMERIC(10, 4) NOT NULL CHECK (water_score >= 0),    -- liters equivalent
  grid_intensity NUMERIC(8, 4) CHECK (grid_intensity >= 0),           -- gCO2e/kWh at time of session
  green_mode     BOOLEAN NOT NULL DEFAULT FALSE,
  recorded_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_sustainability_sessions_student_id ON sustainability_sessions (student_id);
CREATE INDEX idx_sustainability_sessions_recorded_at ON sustainability_sessions (recorded_at);
CREATE INDEX idx_sustainability_sessions_student_recorded ON sustainability_sessions (student_id, recorded_at);

CREATE TABLE sustainability_badges (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  badge_type  TEXT NOT NULL,                               -- 'carbon_conscious_learner', 'green_study_streak', etc.
  semester    TEXT NOT NULL,                               -- e.g. '2025-Fall'
  awarded_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (student_id, badge_type, semester)
);

CREATE INDEX idx_sustainability_badges_student_id ON sustainability_badges (student_id);

CREATE TABLE carbon_offsets (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id       UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  amount_gco2e     NUMERIC(10, 4) NOT NULL CHECK (amount_gco2e > 0),
  cost_usd         NUMERIC(8, 2) NOT NULL CHECK (cost_usd > 0),
  certificate_ref  TEXT NOT NULL,
  provider         TEXT NOT NULL,
  purchased_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_carbon_offsets_student_id ON carbon_offsets (student_id);
