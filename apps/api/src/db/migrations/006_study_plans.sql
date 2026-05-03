-- Migration 006: Study plans and sessions

CREATE TABLE study_plans (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  generated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  total_topics  INTEGER NOT NULL CHECK (total_topics >= 0),  -- invariant anchor
  version       INTEGER NOT NULL DEFAULT 1 CHECK (version > 0)
);

CREATE INDEX idx_study_plans_student_id ON study_plans (student_id);

CREATE TABLE study_sessions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id       UUID NOT NULL REFERENCES study_plans(id) ON DELETE CASCADE,
  subject_id    UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  session_date  DATE NOT NULL,
  session_type  TEXT NOT NULL CHECK (session_type IN ('theory', 'lab', 'revision')),
  completed     BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_study_sessions_plan_id ON study_sessions (plan_id);
CREATE INDEX idx_study_sessions_subject_id ON study_sessions (subject_id);
CREATE INDEX idx_study_sessions_session_date ON study_sessions (session_date);
CREATE INDEX idx_study_sessions_plan_date ON study_sessions (plan_id, session_date);

CREATE TABLE session_topics (
  session_id  UUID NOT NULL REFERENCES study_sessions(id) ON DELETE CASCADE,
  topic_id    UUID NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  PRIMARY KEY (session_id, topic_id)
);

CREATE INDEX idx_session_topics_topic_id ON session_topics (topic_id);
