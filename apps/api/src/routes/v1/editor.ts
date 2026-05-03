/**
 * Report Editor routes.
 *
 * POST /documents                      — create document
 * GET  /documents/:docId               — get document
 * PUT  /documents/:docId               — save document
 * POST /documents/:docId/compile       — compile LaTeX → PDF stub
 * GET  /templates                      — list available templates
 * POST /documents/:docId/ai-assist     — AI writing assistance
 * GET  /documents/:docId/export        — export as PDF stub
 * POST /documents/:docId/collaborators — add collaborator
 */

import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateBody, validateParams } from "../../middleware/validate.js";
import {
  createDocument,
  getDocument,
  saveDocument,
  compileLatex,
  getTemplates,
  aiAssist,
  addCollaborator,
  exportPdf,
} from "../../services/editor.service.js";

const router = Router();

const docIdParamsSchema = z.object({
  docId: z.string().uuid("docId must be a valid UUID"),
});

const createDocBodySchema = z.object({
  title: z.string().min(1).max(255),
  reportType: z.enum(["lab_report", "research_paper", "assignment", "thesis_chapter", "custom"]).default("custom"),
  citationStyle: z.enum(["apa", "mla", "ieee", "chicago"]).default("apa"),
});

const saveDocBodySchema = z.object({
  contentLatex: z.string(),
});

const compileBodySchema = z.object({
  contentLatex: z.string(),
});

const collaboratorBodySchema = z.object({
  email: z.string().email(),
  role: z.enum(["editor", "viewer"]).default("editor"),
});

const aiAssistBodySchema = z.object({
  reportType: z.string().default("custom"),
  citationStyle: z.string().default("apa"),
});

router.post("/documents", requireAuth, validateBody(createDocBodySchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { title, reportType, citationStyle } = req.body as z.infer<typeof createDocBodySchema>;
    const doc = await createDocument(req.user.sub, title, reportType, citationStyle);
    res.status(201).json({ document: doc });
  } catch (err) { next(err); }
});

router.get("/documents/:docId", requireAuth, validateParams(docIdParamsSchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { docId } = req.params as z.infer<typeof docIdParamsSchema>;
    const doc = await getDocument(req.user.sub, docId);
    res.json({ document: doc });
  } catch (err) { next(err); }
});

router.put("/documents/:docId", requireAuth, validateParams(docIdParamsSchema), validateBody(saveDocBodySchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { docId } = req.params as z.infer<typeof docIdParamsSchema>;
    const { contentLatex } = req.body as z.infer<typeof saveDocBodySchema>;
    const doc = await saveDocument(req.user.sub, docId, contentLatex);
    res.json({ document: doc });
  } catch (err) { next(err); }
});

router.post("/documents/:docId/compile", requireAuth, validateParams(docIdParamsSchema), validateBody(compileBodySchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { docId } = req.params as z.infer<typeof docIdParamsSchema>;
    const { contentLatex } = req.body as z.infer<typeof compileBodySchema>;
    const result = await compileLatex(docId, contentLatex);
    res.json(result);
  } catch (err) { next(err); }
});

router.get("/templates", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const templates = await getTemplates(req.user.sub);
    res.json({ templates });
  } catch (err) { next(err); }
});

router.post("/documents/:docId/ai-assist", requireAuth, validateParams(docIdParamsSchema), validateBody(aiAssistBodySchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { docId } = req.params as z.infer<typeof docIdParamsSchema>;
    const { reportType, citationStyle } = req.body as z.infer<typeof aiAssistBodySchema>;
    const result = await aiAssist(docId, reportType, citationStyle);
    res.json(result);
  } catch (err) { next(err); }
});

router.get("/documents/:docId/export", requireAuth, validateParams(docIdParamsSchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { docId } = req.params as z.infer<typeof docIdParamsSchema>;
    const result = await exportPdf(docId, req.user.sub);
    res.json(result);
  } catch (err) { next(err); }
});

router.post("/documents/:docId/collaborators", requireAuth, validateParams(docIdParamsSchema), validateBody(collaboratorBodySchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { docId } = req.params as z.infer<typeof docIdParamsSchema>;
    const { email, role } = req.body as z.infer<typeof collaboratorBodySchema>;
    const result = await addCollaborator(docId, req.user.sub, email, role);
    res.status(201).json(result);
  } catch (err) { next(err); }
});

export default router;
