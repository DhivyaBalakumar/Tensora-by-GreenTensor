-- Migration 005: Subjects, topics, and topic embeddings (pgvector)

CREATE TABLE subjects (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  total_topics  INTEGER NOT NULL DEFAULT 0 CHECK (total_topics >= 0),
  active_mode   TEXT NOT NULL DEFAULT 'theory' CHECK (active_mode IN ('theory', 'practical')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_subjects_student_id ON subjects (student_id);
CREATE UNIQUE INDEX idx_subjects_student_name ON subjects (student_id, name);

CREATE TABLE topics (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id      UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  content_chunks  JSONB,                                   -- extracted text chunks
  topic_type      TEXT NOT NULL CHECK (topic_type IN ('theory', 'lab', 'practical')),
  order_index     INTEGER NOT NULL CHECK (order_index >= 0),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_topics_subject_id ON topics (subject_id);
CREATE INDEX idx_topics_subject_order ON topics (subject_id, order_index);

-- pgvector embeddings: 1536 dimensions (OpenAI text-embedding-3-small / ada-002)
CREATE TABLE topic_embeddings (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id     UUID NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  chunk_index  INTEGER NOT NULL CHECK (chunk_index >= 0),
  embedding    vector(1536) NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (topic_id, chunk_index)
);

-- IVFFlat index for approximate nearest-neighbor search
-- Lists = sqrt(expected_rows); tune after data volume is known
CREATE INDEX idx_topic_embeddings_vector
  ON topic_embeddings
  USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);

-- Per-mode confidence scores (theory vs practical)
CREATE TABLE subject_mode_confidence (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id  UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  mode        TEXT NOT NULL CHECK (mode IN ('theory', 'practical')),
  score       SMALLINT NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (student_id, subject_id, mode)
);

CREATE INDEX idx_subject_mode_confidence_student ON subject_mode_confidence (student_id);
