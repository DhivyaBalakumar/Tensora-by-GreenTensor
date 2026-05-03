/**
 * Progress routes — progress summary, topic confidences, semester timeline.
 *
 * GET /summary              — progress summary per subject
 * GET /:subjectId/topics    — topic confidences for a subject
 * GET /timeline             — semester timeline
 */

import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateParams } from "../../middleware/validate.js";
import {
  getProgressSummary,
  getTopicConfidences,
  getSemesterTimeline,
} from "../../services/progress.service.js";

const router = Router();

const subjectIdParamsSchema = z.object({
  subjectId: z.string().uuid("subjectId must be a valid UUID"),
});

// ─────────────────────────────────────────────
// GET /summary
// ─────────────────────────────────────────────

router.get("/summary", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const result = await getProgressSummary(req.user.sub);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────
// GET /timeline  (must be before /:subjectId routes)
// ─────────────────────────────────────────────

router.get("/timeline", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const result = await getSemesterTimeline(req.user.sub);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────
// GET /:subjectId/topics
// ─────────────────────────────────────────────

router.get(
  "/:subjectId/topics",
  requireAuth,
  validateParams(subjectIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { subjectId } = req.params as z.infer<typeof subjectIdParamsSchema>;
      const result = await getTopicConfidences(req.user.sub, subjectId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
