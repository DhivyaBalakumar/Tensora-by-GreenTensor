/**
 * Onboarding Service — College/Department profile management.
 *
 * Responsibilities:
 * - List institutions and departments (public, no auth required).
 * - Save/get College_Department_Profile for students and professors.
 * - Validate profile completeness (all 3 fields set).
 * - Placeholder for template visibility refresh (actual filtering is query-time).
 */

import { query, withTransaction } from "../lib/database.js";
import { logger } from "../lib/logger.js";
import { AppError } from "../middleware/errorHandler.js";

// ─────────────────────────────────────────────
// DB row types
// ─────────────────────────────────────────────

interface InstitutionRow {
  id: string;
  name: string;
}

interface CollegeRow {
  college_id: string;
  college_name: string;
  department_id: string;
  department_name: string;
}

interface ProfileRow {
  id: string;
  user_id: string;
  user_role: string;
  institution_id: string;
  college_id: string;
  department_id: string;
  institution_name: string;
  college_name: string;
  department_name: string;
  created_at: string;
  updated_at: string;
}

// ─────────────────────────────────────────────
// Public types
// ─────────────────────────────────────────────

export interface Institution {
  id: string;
  name: string;
}

export interface Department {
  id: string;
  name: string;
}

export interface College {
  id: string;
  name: string;
  departments: Department[];
}

export interface CollegeDepartmentProfile {
  id: string;
  userId: string;
  userRole: string;
  institutionId: string;
  collegeId: string;
  departmentId: string;
  institutionName: string;
  collegeName: string;
  departmentName: string;
  createdAt: string;
  updatedAt: string;
}

// ─────────────────────────────────────────────
// 7.1 — List all institutions
// ─────────────────────────────────────────────

/**
 * Return all institutions ordered alphabetically by name.
 */
export async function listInstitutions(): Promise<Institution[]> {
  const rows = await query<InstitutionRow>(
    "SELECT id, name FROM institutions ORDER BY name ASC",
  );
  return rows.map((r) => ({ id: r.id, name: r.name }));
}

// ─────────────────────────────────────────────
// 7.2 — List colleges + departments for an institution
// ─────────────────────────────────────────────

/**
 * Return a nested structure of colleges and their departments
 * for the given institution.
 */
export async function listDepartments(institutionId: string): Promise<College[]> {
  // Verify institution exists
  const inst = await query<{ id: string }>(
    "SELECT id FROM institutions WHERE id = $1",
    [institutionId],
  );
  if (inst.length === 0) {
    throw new AppError(404, "INSTITUTION_NOT_FOUND", "Institution not found");
  }

  const rows = await query<CollegeRow>(
    `SELECT
       c.id   AS college_id,
       c.name AS college_name,
       d.id   AS department_id,
       d.name AS department_name
     FROM colleges c
     JOIN departments d ON d.college_id = c.id
     WHERE c.institution_id = $1
     ORDER BY c.name ASC, d.name ASC`,
    [institutionId],
  );

  // Build nested structure
  const collegeMap = new Map<string, College>();
  for (const row of rows) {
    if (!collegeMap.has(row.college_id)) {
      collegeMap.set(row.college_id, {
        id: row.college_id,
        name: row.college_name,
        departments: [],
      });
    }
    collegeMap.get(row.college_id)!.departments.push({
      id: row.department_id,
      name: row.department_name,
    });
  }

  return Array.from(collegeMap.values());
}

// ─────────────────────────────────────────────
// 7.3 — Save College_Department_Profile (upsert)
// ─────────────────────────────────────────────

/**
 * Upsert a College_Department_Profile for a student or professor.
 * Validates that the college belongs to the institution and the
 * department belongs to the college.
 */
export async function saveProfile(
  userId: string,
  userRole: "student" | "professor",
  institutionId: string,
  collegeId: string,
  departmentId: string,
): Promise<CollegeDepartmentProfile> {
  // Validate college belongs to institution
  const college = await query<{ id: string }>(
    "SELECT id FROM colleges WHERE id = $1 AND institution_id = $2",
    [collegeId, institutionId],
  );
  if (college.length === 0) {
    throw new AppError(
      400,
      "INVALID_COLLEGE",
      "College does not belong to the specified institution",
    );
  }

  // Validate department belongs to college
  const dept = await query<{ id: string }>(
    "SELECT id FROM departments WHERE id = $1 AND college_id = $2",
    [departmentId, collegeId],
  );
  if (dept.length === 0) {
    throw new AppError(
      400,
      "INVALID_DEPARTMENT",
      "Department does not belong to the specified college",
    );
  }

  const rows = await withTransaction(async (client) => {
    const result = await client.query<ProfileRow>(
      `INSERT INTO college_department_profiles
         (user_id, user_role, institution_id, college_id, department_id)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, user_role) DO UPDATE
         SET institution_id = EXCLUDED.institution_id,
             college_id     = EXCLUDED.college_id,
             department_id  = EXCLUDED.department_id,
             updated_at     = now()
       RETURNING id, user_id, user_role, institution_id, college_id, department_id,
                 created_at, updated_at`,
      [userId, userRole, institutionId, collegeId, departmentId],
    );
    return result.rows;
  });

  const row = rows[0];
  if (!row) {
    throw new AppError(500, "PROFILE_SAVE_FAILED", "Failed to save profile");
  }

  // Fetch names for the response
  const profile = await getProfile(userId, userRole);
  if (!profile) {
    throw new AppError(500, "PROFILE_SAVE_FAILED", "Failed to retrieve saved profile");
  }

  // Trigger visibility refresh asynchronously (non-blocking)
  void refreshTemplateVisibility(userId);

  return profile;
}

// ─────────────────────────────────────────────
// 7.4 — Get current profile with names
// ─────────────────────────────────────────────

/**
 * Retrieve the College_Department_Profile for a user, including
 * institution, college, and department names.
 */
export async function getProfile(
  userId: string,
  userRole: string,
): Promise<CollegeDepartmentProfile | null> {
  const rows = await query<ProfileRow>(
    `SELECT
       cdp.id,
       cdp.user_id,
       cdp.user_role,
       cdp.institution_id,
       cdp.college_id,
       cdp.department_id,
       i.name  AS institution_name,
       c.name  AS college_name,
       d.name  AS department_name,
       cdp.created_at,
       cdp.updated_at
     FROM college_department_profiles cdp
     JOIN institutions i ON i.id = cdp.institution_id
     JOIN colleges     c ON c.id = cdp.college_id
     JOIN departments  d ON d.id = cdp.department_id
     WHERE cdp.user_id = $1 AND cdp.user_role = $2`,
    [userId, userRole],
  );

  const row = rows[0];
  if (!row) return null;

  return {
    id: row.id,
    userId: row.user_id,
    userRole: row.user_role,
    institutionId: row.institution_id,
    collegeId: row.college_id,
    departmentId: row.department_id,
    institutionName: row.institution_name,
    collegeName: row.college_name,
    departmentName: row.department_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ─────────────────────────────────────────────
// 7.5 — Validate profile completeness
// ─────────────────────────────────────────────

/**
 * Returns true if the user has a complete profile (institution + college + department).
 * Used to block onboarding progression if any field is missing.
 */
export async function validateProfileComplete(
  userId: string,
  userRole: string,
): Promise<boolean> {
  const rows = await query<{ id: string }>(
    `SELECT id FROM college_department_profiles
     WHERE user_id = $1 AND user_role = $2
       AND institution_id IS NOT NULL
       AND college_id IS NOT NULL
       AND department_id IS NOT NULL`,
    [userId, userRole],
  );
  return rows.length > 0;
}

// ─────────────────────────────────────────────
// 7.6 — Refresh template visibility
// ─────────────────────────────────────────────

/**
 * Placeholder: logs that a template visibility refresh has been triggered.
 * Actual template visibility is filtered at query-time based on the profile,
 * so no cache invalidation is needed in the current implementation.
 * A future implementation may invalidate a Redis cache here.
 */
export async function refreshTemplateVisibility(userId: string): Promise<void> {
  logger.info({ userId }, "Template visibility refresh triggered for user");
  // Future: invalidate Redis cache key `templates:visible:${userId}`
}
