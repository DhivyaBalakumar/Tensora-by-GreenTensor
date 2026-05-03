-- Migration 013: Add content_hash to topics for deduplication

ALTER TABLE topics
  ADD COLUMN IF NOT EXISTS content_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_topics_content_hash ON topics (subject_id, content_hash)
  WHERE content_hash IS NOT NULL;
