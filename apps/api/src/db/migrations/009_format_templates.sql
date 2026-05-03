-- Migration 009: Format templates and template usage tracking

CREATE TABLE format_templates (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  professor_id     UUID NOT NULL REFERENCES professors(id) ON DELETE CASCADE,
  institution_id   UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  college_id       UUID NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  department_id    UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  subject_name     TEXT NOT NULL,
  assignment_type  TEXT NOT NULL CHECK (
    assignment_type IN ('lab_report', 'essay', 'project_report', 'assignment', 'thesis_chapter')
  ),
  academic_year    TEXT NOT NULL,                          -- e.g. '2025-2026'
  file_format      TEXT NOT NULL CHECK (file_format IN ('pdf', 'docx', 'tex')),
  s3_key           TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  version          INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_format_templates_professor_id ON format_templates (professor_id);
CREATE INDEX idx_format_templates_department_id ON format_templates (department_id);
CREATE INDEX idx_format_templates_status ON format_templates (status);
-- Index for visibility lookup: institution + college + department + status
CREATE INDEX idx_format_templates_visibility
  ON format_templates (institution_id, college_id, department_id, status);

CREATE TABLE template_usage (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id    UUID NOT NULL REFERENCES format_templates(id) ON DELETE CASCADE,
  student_id     UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  document_id    UUID NOT NULL,                            -- editor_documents FK added in migration 011
  page_count     SMALLINT CHECK (page_count > 0),
  first_used_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (template_id, student_id, document_id)
);

CREATE INDEX idx_template_usage_template_id ON template_usage (template_id);
CREATE INDEX idx_template_usage_student_id ON template_usage (student_id);
