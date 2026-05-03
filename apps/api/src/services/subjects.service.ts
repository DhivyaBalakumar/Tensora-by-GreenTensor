/**
 * Subjects Service — Theory/Practical toggle and per-mode confidence scores.
 *
 * Tasks 13.1–13.4
 */

import { query } from "../lib/database.js";
import { AppError } from "../middleware/errorHandler.js";

// ─────────────────────────────────────────────
// DB row types
// ─────────────────────────────────────────────

interface SubjectRow {
  id: string;
  student_id: string;
  name: string;
  total_topics: number;
  active_mode: "theory" | "practical";
  created_at: string;
}

interface ModeConfidenceRow {
  mode: "theory" | "practical";
  score: number;
  updated_at: string;
}

// ─────────────────────────────────────────────
// getSubjectMode
// ─────────────────────────────────────────────

/**
 * Return the active_mode for a subject owned by the given student.
 */
export async function getSubjectMode(
  studentId: string,
  subjectId: string,
): Promise<{ subjectId: string; activeMode: "theory" | "practical" }> {
  const rows = await query<SubjectRow>(
    `SELECT id, active_mode
     FROM subjects
     WHERE id = $1 AND student_id = $2`,
    [subjectId, studentId],
  );

  const subject = rows[0];
  if (!subject) {
    throw new AppError(
      404,
      "SUBJECT_NOT_FOUND",
      "Subject not found or does not belong to this student",
    );
  }

  return { subjectId: subject.id, activeMode: subject.active_mode };
}

// ─────────────────────────────────────────────
// setSubjectMode
// ─────────────────────────────────────────────

/**
 * Update the active_mode for a subject owned by the given student.
 * Returns the updated subject row.
 */
export async function setSubjectMode(
  studentId: string,
  subjectId: string,
  mode: "theory" | "practical",
): Promise<{
  subjectId: string;
  name: string;
  activeMode: "theory" | "practical";
  updatedAt: string;
}> {
  const rows = await query<SubjectRow>(
    `UPDATE subjects
     SET active_mode = $1
     WHERE id = $2 AND student_id = $3
     RETURNING id, name, active_mode, created_at`,
    [mode, subjectId, studentId],
  );

  const subject = rows[0];
  if (!subject) {
    throw new AppError(
      404,
      "SUBJECT_NOT_FOUND",
      "Subject not found or does not belong to this student",
    );
  }

  return {
    subjectId: subject.id,
    name: subject.name,
    activeMode: subject.active_mode,
    updatedAt: new Date().toISOString(),
  };
}

// ─────────────────────────────────────────────
// getPerModeConfidence
// ─────────────────────────────────────────────

/**
 * Return per-mode confidence scores (theory and practical) for a subject.
 * If no score exists for a mode, returns 0.
 */
export async function getPerModeConfidence(
  studentId: string,
  subjectId: string,
): Promise<{
  subjectId: string;
  theoryScore: number;
  practicalScore: number;
  theoryUpdatedAt: string | null;
  practicalUpdatedAt: string | null;
}> {
  // Verify subject ownership
  const subjectRows = await query<{ id: string }>(
    `SELECT id FROM subjects WHERE id = $1 AND student_id = $2`,
    [subjectId, studentId],
  );

  if (subjectRows.length === 0) {
    throw new AppError(
      404,
      "SUBJECT_NOT_FOUND",
      "Subject not found or does not belong to this student",
    );
  }

  const confidenceRows = await query<ModeConfidenceRow>(
    `SELECT mode, score, updated_at::text
     FROM subject_mode_confidence
     WHERE student_id = $1 AND subject_id = $2`,
    [studentId, subjectId],
  );

  let theoryScore = 0;
  let practicalScore = 0;
  let theoryUpdatedAt: string | null = null;
  let practicalUpdatedAt: string | null = null;

  for (const row of confidenceRows) {
    if (row.mode === "theory") {
      theoryScore = row.score;
      theoryUpdatedAt = row.updated_at;
    } else if (row.mode === "practical") {
      practicalScore = row.score;
      practicalUpdatedAt = row.updated_at;
    }
  }

  return {
    subjectId,
    theoryScore,
    practicalScore,
    theoryUpdatedAt,
    practicalUpdatedAt,
  };
}
