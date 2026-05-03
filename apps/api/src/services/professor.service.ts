/**
 * Professor Portal Service — format template management.
 */

import { randomUUID } from "crypto";

import { query } from "../lib/database.js";
import { uploadToS3, virusScan } from "../lib/storage.js";
import { getRedisClient } from "../lib/redis.js";
import { logger } from "../lib/logger.js";
import { AppError } from "../middleware/errorHandler.js";

// ─────────────────────────────────────────────
// DB row types
// ─────────────────────────────────────────────

interface TemplateRow {
  id: string;
  professor_id: string;
  institution_id: string;
  college_id: string;
  department_id: string;
  subject_name: string;
  assignment_type: string;
  academic_year: string;
  file_format: string;
  s3_key: string;
  status: "active" | "retired";
  version: number;
  created_at: string;
  updated_at: string;
}

// ─────────────────────────────────────────────
// uploadTemplate
// ─────────────────────────────────────────────

export async function uploadTemplate(
  professorId: string,
  file: { buffer: Buffer; mimeType: string; filename: string },
  subjectName: string,
  assignmentType: string,
  academicYear: string,
): Promise<TemplateRow> {
  // Get professor's profile
  const profRows = await query<{
    institution_id: string;
    college_id: string;
    department_id: string;
  }>(
    "SELECT institution_id, college_id, department_id FROM professors WHERE id = $1",
    [professorId],
  );
  if (profRows.length === 0) throw new AppError(404, "PROFESSOR_NOT_FOUND", "Professor not found");
  const prof = profRows[0]!;

  // Virus scan
  const scan = await virusScan(file.buffer);
  if (!scan.clean) throw new AppError(422, "VIRUS_DETECTED", "File rejected by virus scan");

  // Determine file format
  const formatMap: Record<string, string> = {
    "application/pdf": "pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "application/x-tex": "tex",
    "text/x-tex": "tex",
  };
  const fileFormat = formatMap[file.mimeType] ?? "pdf";

  // Upload to S3
  const s3Key = `templates/${professorId}/${randomUUID()}-${file.filename}`;
  await uploadToS3(file.buffer, s3Key, file.mimeType);

  // Insert template
  const rows = await query<TemplateRow>(
    `INSERT INTO format_templates
       (professor_id, institution_id, college_id, department_id, subject_name, assignment_type, academic_year, file_format, s3_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [
      professorId,
      prof.institution_id,
      prof.college_id,
      prof.department_id,
      subjectName,
      assignmentType,
      academicYear,
      fileFormat,
      s3Key,
    ],
  );
  const template = rows[0];
  if (!template) throw new AppError(500, "UPLOAD_FAILED", "Failed to save template");

  logger.info({ professorId, templateId: template.id, subjectName }, "Format template uploaded");
  return template;
}

// ─────────────────────────────────────────────
// listTemplates
// ─────────────────────────────────────────────

export async function listTemplates(professorId: string): Promise<TemplateRow[]> {
  return query<TemplateRow>(
    "SELECT * FROM format_templates WHERE professor_id = $1 ORDER BY created_at DESC",
    [professorId],
  );
}

// ─────────────────────────────────────────────
// updateTemplate
// ─────────────────────────────────────────────

export async function updateTemplate(
  professorId: string,
  templateId: string,
  updates: { subjectName?: string; assignmentType?: string; academicYear?: string },
): Promise<TemplateRow> {
  const setClauses: string[] = ["version = version + 1", "updated_at = now()"];
  const values: unknown[] = [];
  let idx = 1;

  if (updates.subjectName) { setClauses.push(`subject_name = $${idx++}`); values.push(updates.subjectName); }
  if (updates.assignmentType) { setClauses.push(`assignment_type = $${idx++}`); values.push(updates.assignmentType); }
  if (updates.academicYear) { setClauses.push(`academic_year = $${idx++}`); values.push(updates.academicYear); }

  values.push(templateId, professorId);

  const rows = await query<TemplateRow>(
    `UPDATE format_templates SET ${setClauses.join(", ")}
     WHERE id = $${idx++} AND professor_id = $${idx++}
     RETURNING *`,
    values,
  );
  const template = rows[0];
  if (!template) throw new AppError(404, "TEMPLATE_NOT_FOUND", "Template not found");

  // Notify affected students via Redis
  await notifyStudentsOfTemplateUpdate(templateId, template.subject_name, "updated");

  return template;
}

// ─────────────────────────────────────────────
// retireTemplate
// ─────────────────────────────────────────────

export async function retireTemplate(
  professorId: string,
  templateId: string,
): Promise<void> {
  const rows = await query<{ id: string; subject_name: string }>(
    `UPDATE format_templates SET status = 'retired', updated_at = now()
     WHERE id = $1 AND professor_id = $2
     RETURNING id, subject_name`,
    [templateId, professorId],
  );
  if (rows.length === 0) throw new AppError(404, "TEMPLATE_NOT_FOUND", "Template not found");

  await notifyStudentsOfTemplateUpdate(templateId, rows[0]!.subject_name, "retired");
  logger.info({ professorId, templateId }, "Template retired");
}

// ─────────────────────────────────────────────
// getTemplateStats (anonymized)
// ─────────────────────────────────────────────

export async function getTemplateStats(
  professorId: string,
  templateId: string,
): Promise<{ usageCount: number; avgPageCount: number | null }> {
  // Verify ownership
  const ownerRows = await query<{ id: string }>(
    "SELECT id FROM format_templates WHERE id = $1 AND professor_id = $2",
    [templateId, professorId],
  );
  if (ownerRows.length === 0) throw new AppError(404, "TEMPLATE_NOT_FOUND", "Template not found");

  const statsRows = await query<{ usage_count: string; avg_page_count: string | null }>(
    `SELECT COUNT(*) AS usage_count, AVG(page_count) AS avg_page_count
     FROM template_usage
     WHERE template_id = $1`,
    [templateId],
  );

  const stats = statsRows[0]!;
  return {
    usageCount: parseInt(stats.usage_count, 10),
    avgPageCount: stats.avg_page_count ? Math.round(parseFloat(stats.avg_page_count)) : null,
  };
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

async function notifyStudentsOfTemplateUpdate(
  templateId: string,
  subjectName: string,
  action: "updated" | "retired",
): Promise<void> {
  try {
    // Find students who have used this template
    const studentRows = await query<{ student_id: string }>(
      "SELECT DISTINCT student_id FROM template_usage WHERE template_id = $1",
      [templateId],
    );

    const redis = getRedisClient();
    const notification = JSON.stringify({
      type: `template_${action}`,
      message: `The template for "${subjectName}" has been ${action} by your professor.`,
      templateId,
      timestamp: new Date().toISOString(),
    });

    for (const row of studentRows) {
      await redis.lpush(`notifications:${row.student_id}`, notification);
      await redis.ltrim(`notifications:${row.student_id}`, 0, 49);
    }

    logger.info({ templateId, studentsNotified: studentRows.length, action }, "Students notified of template change");
  } catch (err) {
    logger.warn({ err, templateId }, "Failed to notify students of template update");
  }
}

// ─────────────────────────────────────────────
// Pure visibility filter (for PBT)
// ─────────────────────────────────────────────

export interface TemplateProfile {
  institutionId: string;
  collegeId: string;
  departmentId: string;
}

/**
 * Pure function: returns true if a template is visible to a student with the given profile.
 * P6: template visible ↔ institutionId + collegeId + departmentId all match.
 */
export function isTemplateVisibleToStudent(
  template: TemplateProfile,
  student: TemplateProfile,
): boolean {
  return (
    template.institutionId === student.institutionId &&
    template.collegeId === student.collegeId &&
    template.departmentId === student.departmentId
  );
}
