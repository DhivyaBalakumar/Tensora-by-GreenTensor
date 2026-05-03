-- Migration 011: Report Editor documents and collaborators

CREATE TABLE editor_documents (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id          UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  title             TEXT NOT NULL,
  content_latex     TEXT NOT NULL DEFAULT '',
  report_type       TEXT NOT NULL CHECK (
    report_type IN ('lab_report', 'research_paper', 'assignment', 'thesis_chapter', 'custom')
  ),
  citation_style    TEXT NOT NULL DEFAULT 'apa' CHECK (
    citation_style IN ('apa', 'mla', 'ieee', 'chicago')
  ),
  template_id       UUID REFERENCES format_templates(id) ON DELETE SET NULL,
  is_collaborative  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_editor_documents_owner_id ON editor_documents (owner_id);
CREATE INDEX idx_editor_documents_template_id ON editor_documents (template_id) WHERE template_id IS NOT NULL;

CREATE TABLE document_collaborators (
  document_id  UUID NOT NULL REFERENCES editor_documents(id) ON DELETE CASCADE,
  student_id   UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  role         TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('owner', 'editor', 'viewer')),
  joined_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id, student_id)
);

CREATE INDEX idx_document_collaborators_student_id ON document_collaborators (student_id);

-- Now add the FK from template_usage.document_id to editor_documents
ALTER TABLE template_usage
  ADD CONSTRAINT fk_template_usage_document_id
  FOREIGN KEY (document_id) REFERENCES editor_documents(id) ON DELETE CASCADE;
