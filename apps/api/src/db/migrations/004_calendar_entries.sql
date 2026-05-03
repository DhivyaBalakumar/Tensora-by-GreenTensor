-- Migration 004: Academic calendar entries

CREATE TABLE calendar_entries (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_name  TEXT NOT NULL,
  entry_type    TEXT NOT NULL CHECK (entry_type IN ('exam', 'deadline', 'lab')),
  entry_date    DATE NOT NULL,
  corrected     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_calendar_entries_student_id ON calendar_entries (student_id);
CREATE INDEX idx_calendar_entries_entry_date ON calendar_entries (entry_date);
CREATE INDEX idx_calendar_entries_student_date ON calendar_entries (student_id, entry_date);
