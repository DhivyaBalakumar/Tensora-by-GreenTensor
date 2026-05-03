-- Migration 014: Study aids table for AI-generated summaries, flashcards,
-- concept maps, viva question banks, and cross-subject links.

CREATE TABLE study_aids (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id  UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  topic_id    UUID REFERENCES topics(id) ON DELETE CASCADE,
  aid_type    TEXT NOT NULL CHECK (aid_type IN ('summary','flashcards','concept_map','viva_questions','cross_subject_links')),
  content     JSONB NOT NULL,
  mode        TEXT NOT NULL DEFAULT 'theory' CHECK (mode IN ('theory','practical')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_study_aids_student_subject ON study_aids (student_id, subject_id);
CREATE INDEX idx_study_aids_type ON study_aids (student_id, aid_type);
