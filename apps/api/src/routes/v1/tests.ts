/**
 * Tests routes — practice tests, mock tests, scoring, results, predicted questions,
 * weak topics, and due spaced repetition reviews.
 *
 * POST /practice              — generate practice test
 * POST /mock                  — generate mock test
 * POST /:testId/submit        — submit answers
 * GET  /:testId/results       — get scored results
 * GET  /:subjectId/predicted  — get predicted exam questions
 * GET  /weak-topics           — get weak topics
 * GET  /due-reviews           — get due spaced repetition reviews
 */

import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateBody, validateParams, validateQuery } from "../../middleware/validate.js";
import {
  generatePracticeTest,
  generateMockTest,
  submitTest,
  getTestResults,
  generatePredictedQuestions,
  getWeakTopics,
  getDueReviews,
} from "../../services/tests.service.js";

const router = Router();

// ─────────────────────────────────────────────
// Zod schemas
// ─────────────────────────────────────────────

const practiceBodySchema = z.object({
  subjectId: z.string().uuid(),
  topicId: z.string().uuid().optional(),
});

const mockBodySchema = z.object({
  subjectId: z.string().uuid(),
  durationMins: z.coerce.number().int().min(30).max(180),
});

const submitBodySchema = z.object({
  answers: z.array(
    z.object({
      questionId: z.string().uuid(),
      answer: z.string(),
    }),
  ),
});

const testIdParamsSchema = z.object({
  testId: z.string().uuid("testId must be a valid UUID"),
});

const subjectIdParamsSchema = z.object({
  subjectId: z.string().uuid("subjectId must be a valid UUID"),
});

const weakTopicsQuerySchema = z.object({
  subjectId: z.string().uuid().optional(),
});

// ─────────────────────────────────────────────
// POST /practice
// ─────────────────────────────────────────────

router.post(
  "/practice",
  requireAuth,
  validateBody(practiceBodySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { subjectId, topicId } = req.body as z.infer<typeof practiceBodySchema>;
      const result = await generatePracticeTest(req.user.sub, subjectId, topicId);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// POST /mock
// ─────────────────────────────────────────────

router.post(
  "/mock",
  requireAuth,
  validateBody(mockBodySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { subjectId, durationMins } = req.body as z.infer<typeof mockBodySchema>;
      const result = await generateMockTest(req.user.sub, subjectId, durationMins);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /weak-topics  (must be before /:testId routes)
// ─────────────────────────────────────────────

router.get(
  "/weak-topics",
  requireAuth,
  validateQuery(weakTopicsQuerySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { subjectId } = req.query as z.infer<typeof weakTopicsQuerySchema>;
      const result = await getWeakTopics(req.user.sub, subjectId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /due-reviews  (must be before /:testId routes)
// ─────────────────────────────────────────────

router.get("/due-reviews", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const result = await getDueReviews(req.user.sub);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────
// POST /:testId/submit
// ─────────────────────────────────────────────

router.post(
  "/:testId/submit",
  requireAuth,
  validateParams(testIdParamsSchema),
  validateBody(submitBodySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { testId } = req.params as z.infer<typeof testIdParamsSchema>;
      const { answers } = req.body as z.infer<typeof submitBodySchema>;
      const result = await submitTest(req.user.sub, testId, answers);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /:testId/results
// ─────────────────────────────────────────────

router.get(
  "/:testId/results",
  requireAuth,
  validateParams(testIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { testId } = req.params as z.infer<typeof testIdParamsSchema>;
      const result = await getTestResults(req.user.sub, testId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /:subjectId/predicted
// ─────────────────────────────────────────────

router.get(
  "/:subjectId/predicted",
  requireAuth,
  validateParams(subjectIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { subjectId } = req.params as z.infer<typeof subjectIdParamsSchema>;
      const result = await generatePredictedQuestions(req.user.sub, subjectId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
