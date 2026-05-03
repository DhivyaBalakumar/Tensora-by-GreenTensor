/**
 * RAG routes — retrieval-augmented generation Q&A.
 *
 * POST /query              — embed question, retrieve top-k chunks, call LLM
 * POST /simplify           — simplified explanation of a concept
 * GET  /history/:studentId — Q&A history (own or admin)
 */

import { Router } from "express";
import { z } from "zod";

import { requireAuth, requireRole } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateBody, validateParams } from "../../middleware/validate.js";
import { queryRag, simplifyExplanation } from "../../services/rag.service.js";
import { getRedisClient } from "../../lib/redis.js";
import { logger } from "../../lib/logger.js";

const router = Router();

// ─────────────────────────────────────────────
// Redis Q&A history helpers
// ─────────────────────────────────────────────

const HISTORY_MAX = 50;
const HISTORY_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

function historyKey(studentId: string): string {
  return `rag:history:${studentId}`;
}

interface HistoryEntry {
  question: string;
  answer: string;
  subjectId?: string | undefined;
  foundInMaterials: boolean;
  tokensUsed: number;
  timestamp: string;
}

async function appendHistory(studentId: string, entry: HistoryEntry): Promise<void> {
  const redis = getRedisClient();
  const key = historyKey(studentId);
  const serialized = JSON.stringify(entry);

  // LPUSH + LTRIM to keep max 50 entries (newest first)
  await redis.lpush(key, serialized);
  await redis.ltrim(key, 0, HISTORY_MAX - 1);
  await redis.expire(key, HISTORY_TTL_SECONDS);
}

async function getHistory(studentId: string): Promise<HistoryEntry[]> {
  const redis = getRedisClient();
  const key = historyKey(studentId);
  const items = await redis.lrange(key, 0, -1);
  return items.map((item) => JSON.parse(item) as HistoryEntry);
}

// ─────────────────────────────────────────────
// Zod schemas
// ─────────────────────────────────────────────

const queryBodySchema = z.object({
  question: z.string().min(1).max(2000),
  subjectId: z.string().uuid().optional(),
  sessionId: z.string().optional(),
});

const simplifyBodySchema = z.object({
  concept: z.string().min(1).max(2000),
  subjectId: z.string().uuid().optional(),
});

const studentIdParamsSchema = z.object({
  studentId: z.string().uuid("studentId must be a valid UUID"),
});

// ─────────────────────────────────────────────
// POST /query
// ─────────────────────────────────────────────

router.post(
  "/query",
  requireAuth,
  validateBody(queryBodySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");

      const { question, subjectId, sessionId } = req.body as z.infer<typeof queryBodySchema>;
      const studentId = req.user.sub;

      const result = await queryRag(studentId, question, subjectId, sessionId);

      // Store in history
      await appendHistory(studentId, {
        question,
        answer: result.answer,
        subjectId,
        foundInMaterials: result.foundInMaterials,
        tokensUsed: result.tokensUsed,
        timestamp: new Date().toISOString(),
      }).catch((err) => {
        logger.warn({ err }, "Failed to append RAG history");
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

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
      const studentId = req.user.sub;

      const result = await simplifyExplanation(studentId, concept, subjectId);

      // Store in history
      await appendHistory(studentId, {
        question: `[Simplify] ${concept}`,
        answer: result.answer,
        subjectId,
        foundInMaterials: result.foundInMaterials,
        tokensUsed: result.tokensUsed,
        timestamp: new Date().toISOString(),
      }).catch((err) => {
        logger.warn({ err }, "Failed to append simplify history");
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /history/:studentId
// ─────────────────────────────────────────────

router.get(
  "/history/:studentId",
  requireAuth,
  validateParams(studentIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");

      const { studentId } = req.params as z.infer<typeof studentIdParamsSchema>;

      // Students can only view their own history; admins can view any
      if (
        req.user.sub !== studentId &&
        req.user.role !== "institution_admin" &&
        req.user.role !== "super_admin"
      ) {
        throw new AppError(403, "FORBIDDEN", "You can only view your own Q&A history");
      }

      const history = await getHistory(studentId);
      res.json({ studentId, history });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
