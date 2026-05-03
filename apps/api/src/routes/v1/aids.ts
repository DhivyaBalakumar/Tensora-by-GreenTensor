/**
 * Study Aid routes — AI-generated summaries, flashcards, concept maps,
 * viva question banks, and cross-subject concept links.
 *
 * POST /generate              — generate aids for a subject
 * GET  /:subjectId/summary    — get summaries
 * GET  /:subjectId/flashcards — get flashcards
 * GET  /:subjectId/conceptmap — get concept map
 * GET  /:subjectId/viva       — get viva questions
 * GET  /cross-subject         — get cross-subject links
 * POST /simplify              — simpler explanation of a concept
 */

import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateBody, validateParams } from "../../middleware/validate.js";
import {
  generateSummary,
  generateFlashcards,
  generateConceptMap,
  generateVivaQuestions,
  detectCrossSubjectLinks,
  getStoredAids,
} from "../../services/aids.service.js";
import { simplifyExplanation } from "../../services/rag.service.js";

const router = Router();

// ─────────────────────────────────────────────
// Zod schemas
// ─────────────────────────────────────────────

const generateBodySchema = z.object({
  subjectId: z.string().uuid(),
  topicId: z.string().uuid().optional(),
  aidTypes: z.array(
    z.enum(["summary", "flashcards", "concept_map", "viva_questions"]),
  ).min(1),
  defer: z.boolean().optional().default(false),
});

const subjectIdParamsSchema = z.object({
  subjectId: z.string().uuid("subjectId must be a valid UUID"),
});

const simplifyBodySchema = z.object({
  concept: z.string().min(1).max(2000),
  subjectId: z.string().uuid().optional(),
});

// ─────────────────────────────────────────────
// POST /generate
// ─────────────────────────────────────────────

router.post(
  "/generate",
  requireAuth,
  validateBody(generateBodySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");

      const { subjectId, topicId, aidTypes, defer } = req.body as z.infer<
        typeof generateBodySchema
      >;
      const studentId = req.user.sub;
      const options = { defer };

      const results: Record<string, unknown> = {};

      for (const aidType of aidTypes) {
        switch (aidType) {
          case "summary":
            results["summary"] = await generateSummary(studentId, subjectId, topicId, options);
            break;
          case "flashcards":
            results["flashcards"] = await generateFlashcards(studentId, subjectId, topicId, options);
            break;
          case "concept_map":
            results["conceptMap"] = await generateConceptMap(studentId, subjectId, options);
            break;
          case "viva_questions":
            results["vivaQuestions"] = await generateVivaQuestions(
              studentId,
              subjectId,
              topicId,
              options,
            );
            break;
        }
      }

      res.status(defer ? 202 : 200).json({
        subjectId,
        topicId,
        deferred: defer,
        ...results,
      });
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /:subjectId/summary
// ─────────────────────────────────────────────

router.get(
  "/:subjectId/summary",
  requireAuth,
  validateParams(subjectIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { subjectId } = req.params as z.infer<typeof subjectIdParamsSchema>;
      const rows = await getStoredAids(req.user.sub, subjectId, "summary");
      res.json({ subjectId, summaries: rows.map((r) => r.content) });
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /:subjectId/flashcards
// ─────────────────────────────────────────────

router.get(
  "/:subjectId/flashcards",
  requireAuth,
  validateParams(subjectIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { subjectId } = req.params as z.infer<typeof subjectIdParamsSchema>;
      const rows = await getStoredAids(req.user.sub, subjectId, "flashcards");
      // Flatten arrays of flashcards from each row
      const flashcards = rows.flatMap((r) =>
        Array.isArray(r.content) ? r.content : [r.content],
      );
      res.json({ subjectId, flashcards });
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /:subjectId/conceptmap
// ─────────────────────────────────────────────

router.get(
  "/:subjectId/conceptmap",
  requireAuth,
  validateParams(subjectIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { subjectId } = req.params as z.infer<typeof subjectIdParamsSchema>;
      const rows = await getStoredAids(req.user.sub, subjectId, "concept_map");
      const conceptMap = rows[0]?.content ?? { nodes: [], edges: [] };
      res.json({ subjectId, conceptMap });
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /:subjectId/viva
// ─────────────────────────────────────────────

router.get(
  "/:subjectId/viva",
  requireAuth,
  validateParams(subjectIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { subjectId } = req.params as z.infer<typeof subjectIdParamsSchema>;
      const rows = await getStoredAids(req.user.sub, subjectId, "viva_questions");
      const questions = rows.flatMap((r) =>
        Array.isArray(r.content) ? r.content : [r.content],
      );
      res.json({ subjectId, questions });
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /cross-subject
// ─────────────────────────────────────────────

router.get("/cross-subject", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const result = await detectCrossSubjectLinks(req.user.sub);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────
// POST /simplify
// ─────────────────────────────────────────────

router.post(
  "/simplify",
  requireAuth,
  validateBody(simplifyBodySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { concept, subjectId } = req.body as z.infer<typeof simplifyBodySchema>;
      const result = await simplifyExplanation(req.user.sub, concept, subjectId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
