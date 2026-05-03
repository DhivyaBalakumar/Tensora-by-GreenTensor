/**
 * Subjects routes — Theory/Practical toggle and per-mode confidence scores.
 *
 * GET /api/v1/subjects/:subjectId/mode        — get current toggle mode
 * PUT /api/v1/subjects/:subjectId/mode        — set mode (body: { mode })
 * GET /api/v1/subjects/:subjectId/confidence  — get per-mode confidence scores
 */

import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateBody, validateParams } from "../../middleware/validate.js";
import {
  getPerModeConfidence,
  getSubjectMode,
  setSubjectMode,
} from "../../services/subjects.service.js";

const router = Router();

// ─────────────────────────────────────────────
// Zod schemas
// ─────────────────────────────────────────────

const subjectIdParamsSchema = z.object({
  subjectId: z.string().uuid("subjectId must be a valid UUID"),
});

const setModeBodySchema = z.object({
  mode: z.enum(["theory", "practical"], {
    errorMap: () => ({ message: 'mode must be "theory" or "practical"' }),
  }),
});

// ─────────────────────────────────────────────
// GET /:subjectId/mode — get current toggle mode
// ─────────────────────────────────────────────

router.get(
  "/:subjectId/mode",
  requireAuth,
  validateParams(subjectIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { subjectId } = req.params as z.infer<typeof subjectIdParamsSchema>;
      const result = await getSubjectMode(req.user.sub, subjectId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// PUT /:subjectId/mode — set toggle mode
// ─────────────────────────────────────────────

router.put(
  "/:subjectId/mode",
  requireAuth,
  validateParams(subjectIdParamsSchema),
  validateBody(setModeBodySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { subjectId } = req.params as z.infer<typeof subjectIdParamsSchema>;
      const { mode } = req.body as z.infer<typeof setModeBodySchema>;
      const result = await setSubjectMode(req.user.sub, subjectId, mode);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /:subjectId/confidence — get per-mode confidence scores
// ─────────────────────────────────────────────

router.get(
  "/:subjectId/confidence",
  requireAuth,
  validateParams(subjectIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { subjectId } = req.params as z.infer<typeof subjectIdParamsSchema>;
      const result = await getPerModeConfidence(req.user.sub, subjectId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
