/**
 * ESG routes — institutional sustainability reporting.
 *
 * GET /dashboard     — ESG dashboard (institution_admin or super_admin)
 * GET /report        — export report (?format=csv|pdf)
 * GET /certification — certification status
 * GET /leaderboard   — anonymized carbon leaderboard
 */

import { Router } from "express";
import { z } from "zod";

import { requireAuth, requireRole } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateQuery } from "../../middleware/validate.js";
import {
  getEsgDashboard,
  getCertificationStatus,
  exportEsgReport,
} from "../../services/esg.service.js";
import { getLeaderboard } from "../../services/sustainability.service.js";
import { query } from "../../lib/database.js";

const router = Router();

const reportQuerySchema = z.object({
  format: z.enum(["csv", "pdf"]).default("csv"),
});

// Helper: resolve institution_id for the caller
async function resolveInstitutionId(userId: string, role: string): Promise<string> {
  if (role === "institution_admin" || role === "super_admin") {
    // For admins, look up their institution via students table (or a future admins table)
    const rows = await query<{ institution_id: string | null }>(
      "SELECT institution_id FROM students WHERE id = $1",
      [userId],
    );
    const institutionId = rows[0]?.institution_id;
    if (!institutionId) throw new AppError(400, "NO_INSTITUTION", "No institution associated with this account");
    return institutionId;
  }
  throw new AppError(403, "FORBIDDEN", "Insufficient permissions");
}

router.get(
  "/dashboard",
  requireAuth,
  requireRole("institution_admin", "super_admin"),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const institutionId = await resolveInstitutionId(req.user.sub, req.user.role);
      const dashboard = await getEsgDashboard(institutionId);
      res.json(dashboard);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/report",
  requireAuth,
  requireRole("institution_admin", "super_admin"),
  validateQuery(reportQuerySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { format } = req.query as z.infer<typeof reportQuerySchema>;
      const institutionId = await resolveInstitutionId(req.user.sub, req.user.role);
      const result = await exportEsgReport(institutionId, format);
      res.setHeader("Content-Type", result.contentType);
      res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
      res.send(result.content);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/certification",
  requireAuth,
  requireRole("institution_admin", "super_admin"),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const institutionId = await resolveInstitutionId(req.user.sub, req.user.role);
      const status = await getCertificationStatus(institutionId);
      res.json(status);
    } catch (err) {
      next(err);
    }
  },
);

router.get("/leaderboard", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const rows = await query<{ institution_id: string | null }>(
      "SELECT institution_id FROM students WHERE id = $1",
      [req.user.sub],
    );
    const institutionId = rows[0]?.institution_id;
    if (!institutionId) throw new AppError(400, "NO_INSTITUTION", "No institution associated");
    const leaderboard = await getLeaderboard(institutionId);
    res.json(leaderboard);
  } catch (err) {
    next(err);
  }
});

export default router;
