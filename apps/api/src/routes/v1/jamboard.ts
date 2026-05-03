/**
 * Jam Board routes.
 * Note: WebSocket real-time sync requires Socket.io/ws server setup (not included here).
 * REST endpoints handle state persistence; real-time sync would use WebSockets in production.
 */

import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateBody, validateParams } from "../../middleware/validate.js";
import {
  createBoard,
  getBoardState,
  toggleJoinLink,
  joinBoard,
  endSession,
  sendInvitation,
  updateCanvasState,
  updateNotes,
  getFlashcardDecks,
  upsertFlashcardDeck,
} from "../../services/jamboard.service.js";

const router = Router();

const boardIdParamsSchema = z.object({
  boardId: z.string().uuid("boardId must be a valid UUID"),
});

router.post("/", requireAuth, validateBody(z.object({
  subjectId: z.string().uuid(),
  title: z.string().min(1).max(255),
})), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { subjectId, title } = req.body as { subjectId: string; title: string };
    const result = await createBoard(req.user.sub, subjectId, title);
    res.status(201).json(result);
  } catch (err) { next(err); }
});

router.get("/:boardId", requireAuth, validateParams(boardIdParamsSchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { boardId } = req.params as z.infer<typeof boardIdParamsSchema>;
    const state = await getBoardState(boardId, req.user.sub);
    res.json(state);
  } catch (err) { next(err); }
});

router.put("/:boardId/link", requireAuth, validateParams(boardIdParamsSchema), validateBody(z.object({ active: z.boolean() })), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { boardId } = req.params as z.infer<typeof boardIdParamsSchema>;
    const { active } = req.body as { active: boolean };
    const result = await toggleJoinLink(boardId, req.user.sub, active);
    res.json(result);
  } catch (err) { next(err); }
});

router.post("/:boardId/join", requireAuth, validateParams(boardIdParamsSchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { boardId } = req.params as z.infer<typeof boardIdParamsSchema>;
    const token = (req.body as { token?: string }).token;
    const result = await joinBoard(boardId, req.user.sub, token);
    res.json(result);
  } catch (err) { next(err); }
});

router.post("/:boardId/end", requireAuth, validateParams(boardIdParamsSchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { boardId } = req.params as z.infer<typeof boardIdParamsSchema>;
    const result = await endSession(boardId, req.user.sub);
    res.json(result);
  } catch (err) { next(err); }
});

router.post("/:boardId/invite", requireAuth, validateParams(boardIdParamsSchema), validateBody(z.object({ email: z.string().email() })), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { boardId } = req.params as z.infer<typeof boardIdParamsSchema>;
    const { email } = req.body as { email: string };
    const result = await sendInvitation(boardId, req.user.sub, email);
    res.json(result);
  } catch (err) { next(err); }
});

router.put("/:boardId/canvas", requireAuth, validateParams(boardIdParamsSchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { boardId } = req.params as z.infer<typeof boardIdParamsSchema>;
    await updateCanvasState(boardId, req.user.sub, req.body as Record<string, unknown>);
    res.status(204).send();
  } catch (err) { next(err); }
});

router.put("/:boardId/notes", requireAuth, validateParams(boardIdParamsSchema), validateBody(z.object({ content: z.string() })), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { boardId } = req.params as z.infer<typeof boardIdParamsSchema>;
    const { content } = req.body as { content: string };
    await updateNotes(boardId, req.user.sub, content);
    res.status(204).send();
  } catch (err) { next(err); }
});

router.get("/:boardId/flashcards", requireAuth, validateParams(boardIdParamsSchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { boardId } = req.params as z.infer<typeof boardIdParamsSchema>;
    const decks = await getFlashcardDecks(boardId);
    res.json({ decks });
  } catch (err) { next(err); }
});

router.post("/:boardId/flashcards", requireAuth, validateParams(boardIdParamsSchema), validateBody(z.object({
  title: z.string().min(1),
  cards: z.array(z.object({ front: z.string(), back: z.string() })),
})), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { boardId } = req.params as z.infer<typeof boardIdParamsSchema>;
    const { title, cards } = req.body as { title: string; cards: Array<{ front: string; back: string }> };
    const deck = await upsertFlashcardDeck(boardId, req.user.sub, title, cards);
    res.status(201).json({ deck });
  } catch (err) { next(err); }
});

router.get("/:boardId/participants", requireAuth, validateParams(boardIdParamsSchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { boardId } = req.params as z.infer<typeof boardIdParamsSchema>;
    const state = await getBoardState(boardId, req.user.sub);
    res.json({ participants: state.participants });
  } catch (err) { next(err); }
});

export default router;
