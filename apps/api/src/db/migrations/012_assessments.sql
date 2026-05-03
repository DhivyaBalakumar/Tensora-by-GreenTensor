-- Migration 012: Tests, questions, confidence scores, and spaced repetition

CREATE TABLE tests (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id    UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  test_type     TEXT NOT NULL CHECK (test_type IN ('practice', 'mock')),
  duration_mins SMALLINT CHECK (duration_mins > 0),        -- null for practice tests
  status        TEXT NOT NULL CHECK (status IN ('pending', 'active', 'submitted', 'scored')),
  started_at    TIMESTAMPTZ,
  submitted_at  TIMESTAMPTZ,
  score_pct     NUMERIC(5, 2) CHECK (score_pct BETWEEN 0 AND 100),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_tests_student_id ON tests (student_id);
CREATE INDEX idx_tests_subject_id ON tests (subject_id);
CREATE INDEX idx_tests_status ON tests (status);
CREATE INDEX idx_tests_student_subject ON tests (student_id, subject_id);

CREATE TABLE test_questions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id         UUID NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  topic_id        UUID NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  question_text   TEXT NOT NULL,
  options         JSONB,                                   -- for MCQ; null for open-ended
  correct_answer  TEXT NOT NULL,
  explanation     TEXT NOT NULL,
  difficulty      SMALLINT NOT NULL CHECK (difficulty BETWEEN 1 AND 5),
  student_answer  TEXT,
  is_correct      BOOLEAN
);

CREATE INDEX idx_test_questions_test_id ON test_questions (test_id);
CREATE INDEX idx_test_questions_topic_id ON test_questions (topic_id);

CREATE TABLE confidence_scores (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  topic_id    UUID NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  score       SMALLINT NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (student_id, topic_id)
);

CREATE INDEX idx_confidence_scores_student_id ON confidence_scores (student_id);
CREATE INDEX idx_confidence_scores_topic_id ON confidence_scores (topic_id);

-- SM-2 spaced repetition algorithm state
CREATE TABLE spaced_repetition_schedule (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  topic_id        UUID NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  next_review_at  TIMESTAMPTZ NOT NULL,
  interval_days   SMALLINT NOT NULL DEFAULT 1 CHECK (interval_days > 0),
  ease_factor     NUMERIC(4, 2) NOT NULL DEFAULT 2.5 CHECK (ease_factor >= 1.3),
  repetitions     SMALLINT NOT NULL DEFAULT 0 CHECK (repetitions >= 0),
  UNIQUE (student_id, topic_id)
);

CREATE INDEX idx_spaced_repetition_student_id ON spaced_repetition_schedule (student_id);
CREATE INDEX idx_spaced_repetition_next_review ON spaced_repetition_schedule (next_review_at);
CREATE INDEX idx_spaced_repetition_student_review
  ON spaced_repetition_schedule (student_id, next_review_at);
