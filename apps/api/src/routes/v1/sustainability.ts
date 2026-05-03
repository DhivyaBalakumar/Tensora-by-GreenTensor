/**
 * Sustainability routes
 *
 * GET  /dashboard       — get student sustainability dashboard
 * GET  /grid            — get current grid carbon intensity
 * PUT  /green-mode      — enable/disable Green Study Mode
 * GET  /badges          — get earned badges for current semester
 * POST /offset          — purchase carbon offset
 * GET  /report/weekly   — get weekly sustainability report
 * GET  /leaderboard     — anonymized carbon leaderboard (institution_admin or student)
 * GET  /deferred        — deferred job status for current student
 */

import { Router } from "express";
import { z } from "zod";

import { requireAuth, requireRole } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateBody } from "../../middleware/validate.js";
import {
  getDashboard,
  getGridIntensity,
  enableGreenMode,
  checkAndAwardBadges,
  purchaseOffset,
  getWeeklyReport,
  getDeferralStatus,
  getLeaderboard,
} from "../../services/sustainability.service.js";
import { getCurrentSemester } from "../../lib/sustainabilityFormulas.js";
import { query } from "../../lib/database.js";

const router = Router();

// ─────────────────────────────────────────────
// Zod schemas
// ─────────────────────────────────────────────

const greenModeBodySchema = z.object({
  enabled: z.boolean(),
});

const offsetBodySchema = z.object({
  amountGco2e: z.number().positive("amountGco2e must be positive"),
});

// ─────────────────────────────────────────────
// GET /dashboard
// ─────────────────────────────────────────────

router.get("/dashboard", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const dashboard = await getDashboard(req.user.sub);
    res.json(dashboard);
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────
// GET /grid
// ─────────────────────────────────────────────

router.get("/grid", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const result = await getGridIntensity();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────
// PUT /green-mode
// ─────────────────────────────────────────────

router.put(
  "/green-mode",
  requireAuth,
  validateBody(greenModeBodySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { enabled } = req.body as z.infer<typeof greenModeBodySchema>;
      const result = await enableGreenMode(req.user.sub, enabled);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /badges
// ─────────────────────────────────────────────

router.get("/badges", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");

    const semester = getCurrentSemester();
    const badges = await query<{
      id: string;
      badge_type: string;
      semester: string;
      awarded_at: string;
    }>(
      `SELECT id, badge_type, semester, awarded_at
       FROM sustainability_badges
       WHERE student_id = $1 AND semester = $2
       ORDER BY awarded_at DESC`,
      [req.user.sub, semester],
    );

    res.json({ semester, badges });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────
// POST /offset
// ─────────────────────────────────────────────

router.post(
  "/offset",
  requireAuth,
  validateBody(offsetBodySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { amountGco2e } = req.body as z.infer<typeof offsetBodySchema>;
      const result = await purchaseOffset(req.user.sub, amountGco2e);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /report/weekly
// ─────────────────────────────────────────────

router.get("/report/weekly", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const report = await getWeeklyReport(req.user.sub);
    res.json(report);
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────
// GET /leaderboard — anonymized carbon leaderboard
// ─────────────────────────────────────────────

router.get("/leaderboard", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");

    // Resolve institution_id: institution_admin uses their own institution,
    // students use their own institution from the DB.
    let institutionId: string | null = null;

    const studentRows = await query<{ institution_id: string | null }>(
      "SELECT institution_id FROM students WHERE id = $1",
      [req.user.sub],
    );
    institutionId = studentRows[0]?.institution_id ?? null;

    if (!institutionId) {
      throw new AppError(400, "NO_INSTITUTION", "Student is not associated with an institution");
    }

    const leaderboard = await getLeaderboard(institutionId);
    res.json(leaderboard);
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────
// GET /deferred — deferred job status
// ─────────────────────────────────────────────

router.get("/deferred", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const status = await getDeferralStatus(req.user.sub);
    res.json(status);
  } catch (err) {
    next(err);
  }
});

export default router;
