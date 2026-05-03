/**
 * Report Editor Service — LaTeX document management, templates, AI assist, collaboration.
 */

import crypto from "node:crypto";

import { query, withTransaction } from "../lib/database.js";
import { logger } from "../lib/logger.js";
import { AppError } from "../middleware/errorHandler.js";

// ─────────────────────────────────────────────
// Built-in templates
// ─────────────────────────────────────────────

const BUILTIN_TEMPLATES = [
  {
    id: "builtin-lab-report",
    title: "Lab Report",
    type: "lab_report",
    source: "builtin" as const,
    content: `\\documentclass{article}
\\title{Lab Report}
\\author{Student Name}
\\date{\\today}
\\begin{document}
\\maketitle
\\section{Objective}
% State the objective of the experiment.
\\section{Materials}
% List materials used.
\\section{Procedure}
% Describe the procedure.
\\section{Results}
% Present your results.
\\section{Discussion}
% Discuss your findings.
\\section{Conclusion}
% Summarize conclusions.
\\end{document}`,
  },
  {
    id: "builtin-research-paper",
    title: "Research Paper",
    type: "research_paper",
    source: "builtin" as const,
    content: `\\documentclass{article}
\\title{Research Paper Title}
\\author{Author Name}
\\date{\\today}
\\begin{document}
\\maketitle
\\begin{abstract}
% Write your abstract here.
\\end{abstract}
\\section{Introduction}
\\section{Literature Review}
\\section{Methodology}
\\section{Results}
\\section{Discussion}
\\section{Conclusion}
\\bibliographystyle{apa}
\\bibliography{references}
\\end{document}`,
  },
  {
    id: "builtin-assignment",
    title: "Assignment",
    type: "assignment",
    source: "builtin" as const,
    content: `\\documentclass{article}
\\title{Assignment Title}
\\author{Student Name}
\\date{\\today}
\\begin{document}
\\maketitle
\\section{Question 1}
% Your answer here.
\\section{Question 2}
% Your answer here.
\\end{document}`,
  },
  {
    id: "builtin-thesis-chapter",
    title: "Thesis Chapter",
    type: "thesis_chapter",
    source: "builtin" as const,
    content: `\\documentclass[12pt]{report}
\\begin{document}
\\chapter{Chapter Title}
\\section{Introduction}
\\section{Background}
\\section{Methodology}
\\section{Results and Analysis}
\\section{Summary}
\\end{document}`,
  },
];

// ─────────────────────────────────────────────
// DB row types
// ─────────────────────────────────────────────

interface DocumentRow {
  id: string;
  owner_id: string;
  title: string;
  content_latex: string;
  report_type: string;
  citation_style: string;
  template_id: string | null;
  is_collaborative: boolean;
  created_at: string;
  updated_at: string;
}

interface CollaboratorRow {
  student_id: string;
  role: string;
  joined_at: string;
}

// ─────────────────────────────────────────────
// createDocument
// ─────────────────────────────────────────────

export async function createDocument(
  ownerId: string,
  title: string,
  reportType: string,
  citationStyle: string,
): Promise<DocumentRow> {
  const rows = await query<DocumentRow>(
    `INSERT INTO editor_documents (owner_id, title, report_type, citation_style)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [ownerId, title, reportType, citationStyle],
  );
  const doc = rows[0];
  if (!doc) throw new AppError(500, "CREATE_FAILED", "Failed to create document");

  // Add owner as collaborator
  await query(
    `INSERT INTO document_collaborators (document_id, student_id, role)
     VALUES ($1, $2, 'owner') ON CONFLICT DO NOTHING`,
    [doc.id, ownerId],
  );

  logger.info({ ownerId, docId: doc.id, title }, "Editor document created");
  return doc;
}

// ─────────────────────────────────────────────
// getDocument
// ─────────────────────────────────────────────

export async function getDocument(
  userId: string,
  docId: string,
): Promise<DocumentRow & { collaborators: CollaboratorRow[] }> {
  const rows = await query<DocumentRow>(
    "SELECT * FROM editor_documents WHERE id = $1",
    [docId],
  );
  const doc = rows[0];
  if (!doc) throw new AppError(404, "DOC_NOT_FOUND", "Document not found");

  // Check access: owner or collaborator
  if (doc.owner_id !== userId) {
    const collabRows = await query<{ student_id: string }>(
      "SELECT student_id FROM document_collaborators WHERE document_id = $1 AND student_id = $2",
      [docId, userId],
    );
    if (collabRows.length === 0) {
      throw new AppError(403, "FORBIDDEN", "You do not have access to this document");
    }
  }

  const collaborators = await query<CollaboratorRow>(
    "SELECT student_id, role, joined_at FROM document_collaborators WHERE document_id = $1",
    [docId],
  );

  return { ...doc, collaborators };
}

// ─────────────────────────────────────────────
// saveDocument
// ─────────────────────────────────────────────

export async function saveDocument(
  userId: string,
  docId: string,
  contentLatex: string,
): Promise<DocumentRow> {
  // Verify access
  await getDocument(userId, docId);

  const rows = await query<DocumentRow>(
    `UPDATE editor_documents
     SET content_latex = $1, updated_at = now()
     WHERE id = $2
     RETURNING *`,
    [contentLatex, docId],
  );
  const doc = rows[0];
  if (!doc) throw new AppError(404, "DOC_NOT_FOUND", "Document not found");
  return doc;
}

// ─────────────────────────────────────────────
// compileLatex (stub)
// ─────────────────────────────────────────────

export async function compileLatex(
  _docId: string,
  _contentLatex: string,
): Promise<{ success: boolean; pdfBase64: string; errors: string[] }> {
  logger.info("LaTeX compilation stub — real compilation requires Docker sandbox");
  return {
    success: true,
    pdfBase64: "LATEX_COMPILE_STUB_BASE64",
    errors: [],
  };
}

// ─────────────────────────────────────────────
// getTemplates
// ─────────────────────────────────────────────

export async function getTemplates(studentId: string): Promise<Array<{
  id: string;
  title: string;
  type: string;
  source: "builtin" | "professor";
  subjectName?: string;
  assignmentType?: string;
}>> {
  // Get student's college_department_profile for visibility filtering
  const profileRows = await query<{
    institution_id: string;
    college_id: string;
    department_id: string;
  }>(
    `SELECT institution_id, college_id, department_id
     FROM college_department_profiles
     WHERE user_id = $1 AND user_role = 'student'`,
    [studentId],
  );

  const professorTemplates: Array<{
    id: string;
    title: string;
    type: string;
    source: "professor";
    subjectName: string;
    assignmentType: string;
  }> = [];

  if (profileRows.length > 0) {
    const profile = profileRows[0]!;
    const templateRows = await query<{
      id: string;
      subject_name: string;
      assignment_type: string;
    }>(
      `SELECT id, subject_name, assignment_type
       FROM format_templates
       WHERE institution_id = $1
         AND college_id = $2
         AND department_id = $3
         AND status = 'active'
       ORDER BY created_at DESC`,
      [profile.institution_id, profile.college_id, profile.department_id],
    );

    for (const t of templateRows) {
      professorTemplates.push({
        id: t.id,
        title: `${t.subject_name} — ${t.assignment_type.replace(/_/g, " ")}`,
        type: t.assignment_type,
        source: "professor",
        subjectName: t.subject_name,
        assignmentType: t.assignment_type,
      });
    }
  }

  return [
    ...BUILTIN_TEMPLATES.map((t) => ({ id: t.id, title: t.title, type: t.type, source: t.source })),
    ...professorTemplates,
  ];
}

// ─────────────────────────────────────────────
// aiAssist (stub)
// ─────────────────────────────────────────────

export async function aiAssist(
  _docId: string,
  reportType: string,
  citationStyle: string,
): Promise<{ structureSuggestion: string; citationExample: string }> {
  const structures: Record<string, string> = {
    lab_report: "Objective → Materials → Procedure → Results → Discussion → Conclusion",
    research_paper: "Abstract → Introduction → Literature Review → Methodology → Results → Discussion → Conclusion",
    assignment: "Introduction → Main Body (Q1, Q2, ...) → Conclusion",
    thesis_chapter: "Introduction → Background → Methodology → Results → Summary",
    custom: "Introduction → Main Content → Conclusion",
  };

  const citations: Record<string, string> = {
    apa: "Author, A. A. (Year). Title of work. Publisher.",
    mla: "Author Last, First. Title of Work. Publisher, Year.",
    ieee: "[1] A. Author, \"Title,\" Journal, vol. 1, pp. 1-10, Year.",
    chicago: "Author Last, First. Year. Title. City: Publisher.",
  };

  return {
    structureSuggestion: structures[reportType] ?? structures["custom"]!,
    citationExample: citations[citationStyle] ?? citations["apa"]!,
  };
}

// ─────────────────────────────────────────────
// addCollaborator
// ─────────────────────────────────────────────

export async function addCollaborator(
  docId: string,
  ownerId: string,
  collaboratorEmail: string,
  role: "editor" | "viewer",
): Promise<{ added: boolean; studentId: string }> {
  // Verify caller is owner
  const docRows = await query<{ owner_id: string }>(
    "SELECT owner_id FROM editor_documents WHERE id = $1",
    [docId],
  );
  if (!docRows[0] || docRows[0].owner_id !== ownerId) {
    throw new AppError(403, "FORBIDDEN", "Only the document owner can add collaborators");
  }

  // Find student by email
  const studentRows = await query<{ id: string }>(
    "SELECT id FROM students WHERE email = $1 AND deleted_at IS NULL",
    [collaboratorEmail.toLowerCase().trim()],
  );
  if (studentRows.length === 0) {
    throw new AppError(404, "STUDENT_NOT_FOUND", "No student found with that email");
  }
  const studentId = studentRows[0]!.id;

  await query(
    `INSERT INTO document_collaborators (document_id, student_id, role)
     VALUES ($1, $2, $3)
     ON CONFLICT (document_id, student_id) DO UPDATE SET role = $3`,
    [docId, studentId, role],
  );

  // Mark document as collaborative
  await query(
    "UPDATE editor_documents SET is_collaborative = TRUE WHERE id = $1",
    [docId],
  );

  return { added: true, studentId };
}

// ─────────────────────────────────────────────
// exportPdf (stub)
// ─────────────────────────────────────────────

export async function exportPdf(
  docId: string,
  userId: string,
): Promise<{ pdfBase64: string; filename: string }> {
  const doc = await getDocument(userId, docId);
  const hash = crypto.createHash("sha256").update(doc.content_latex).digest("hex").slice(0, 8);
  return {
    pdfBase64: "PDF_EXPORT_STUB_BASE64",
    filename: `${doc.title.replace(/\s+/g, "-")}-${hash}.pdf`,
  };
}
