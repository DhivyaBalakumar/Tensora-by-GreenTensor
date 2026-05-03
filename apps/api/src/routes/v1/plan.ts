/**
 * Plan routes — study plan generation, session management, and iCalendar export.
 *
 * POST /generate                — generate study plan (requireAuth)
 * GET  /:studentId              — get current plan (requireAuth, own or admin)
 * PUT  /:studentId/complete     — mark session complete (body: { sessionId })
 * POST /:studentId/reschedule   — trigger rescheduling
 * GET  /:studentId/alerts       — get insufficiency alerts
 * GET  /:studentId/export.ics   — download iCalendar file
 */

import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateBody, validateParams } from "../../middleware/validate.js";
import {
  exportICalendar,
  generateStudyPlan,
  getInsufficientTimeAlerts,
  getStudyPlan,
  markSessionComplete,
  reschedulePlan,
} from "../../services/plan.service.js";

const router = Router();

// ─────────────────────────────────────────────
// Zod schemas
// ─────────────────────────────────────────────

const studentIdParamsSchema = z.object({
  studentId: z.string().uuid("studentId must be a valid UUID"),
});

const completeSessionBodySchema = z.object({
  sessionId: z.string().uuid("sessionId must be a valid UUID"),
});

// ─────────────────────────────────────────────
// POST /generate — generate study plan
// ─────────────────────────────────────────────

router.post("/generate", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const result = await generateStudyPlan(req.user.sub);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────
// GET /:studentId — get current plan
// ─────────────────────────────────────────────

router.get(
  "/:studentId",
  requireAuth,
  validateParams(studentIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { studentId } = req.params as z.infer<typeof studentIdParamsSchema>;

      // Only the student themselves or an admin can view the plan
      if (
        req.user.sub !== studentId &&
        req.user.role !== "institution_admin" &&
        req.user.role !== "super_admin"
      ) {
        throw new AppError(403, "FORBIDDEN", "You can only view your own study plan");
      }

      const plan = await getStudyPlan(studentId);
      if (!plan) {
        throw new AppError(404, "NO_PLAN", "No study plan found for this student");
      }

      res.json(plan);
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// PUT /:studentId/complete — mark session complete
// ─────────────────────────────────────────────

router.put(
  "/:studentId/complete",
  requireAuth,
  validateParams(studentIdParamsSchema),
  validateBody(completeSessionBodySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { studentId } = req.params as z.infer<typeof studentIdParamsSchema>;

      if (req.user.sub !== studentId) {
        throw new AppError(403, "FORBIDDEN", "You can only update your own sessions");
      }

      const { sessionId } = req.body as z.infer<typeof completeSessionBodySchema>;
      const session = await markSessionComplete(studentId, sessionId);
      res.json({ session });
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// POST /:studentId/reschedule — trigger rescheduling
// ─────────────────────────────────────────────

router.post(
  "/:studentId/reschedule",
  requireAuth,
  validateParams(studentIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { studentId } = req.params as z.infer<typeof studentIdParamsSchema>;

      if (req.user.sub !== studentId) {
        throw new AppError(403, "FORBIDDEN", "You can only reschedule your own plan");
      }

      const result = await reschedulePlan(studentId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /:studentId/alerts — get insufficiency alerts
// ─────────────────────────────────────────────

router.get(
  "/:studentId/alerts",
  requireAuth,
  validateParams(studentIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { studentId } = req.params as z.infer<typeof studentIdParamsSchema>;

      if (
        req.user.sub !== studentId &&
        req.user.role !== "institution_admin" &&
        req.user.role !== "super_admin"
      ) {
        throw new AppError(403, "FORBIDDEN", "You can only view your own alerts");
      }

      const alerts = await getInsufficientTimeAlerts(studentId);
      res.json({ alerts });
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /:studentId/export.ics — download iCalendar file
// ─────────────────────────────────────────────

router.get(
  "/:studentId/export.ics",
  requireAuth,
  validateParams(studentIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { studentId } = req.params as z.infer<typeof studentIdParamsSchema>;

      if (
        req.user.sub !== studentId &&
        req.user.role !== "institution_admin" &&
        req.user.role !== "super_admin"
      ) {
        throw new AppError(403, "FORBIDDEN", "You can only export your own calendar");
      }

      const icsContent = await exportICalendar(studentId);

      res.setHeader("Content-Type", "text/calendar; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="study-plan-${studentId}.ics"`,
      );
      res.send(icsContent);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
