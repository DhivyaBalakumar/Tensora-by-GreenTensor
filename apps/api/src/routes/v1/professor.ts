/**
 * Professor Portal routes.
 */

import type { RequestHandler } from "express";
import multer from "multer";
import { Router } from "express";
import { z } from "zod";

import { requireAuth, requireRole } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateParams, validateBody } from "../../middleware/validate.js";
import {
  uploadTemplate,
  listTemplates,
  updateTemplate,
  retireTemplate,
  getTemplateStats,
} from "../../services/professor.service.js";

const router = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

const templateIdParamsSchema = z.object({
  id: z.string().uuid("id must be a valid UUID"),
});

const updateBodySchema = z.object({
  subjectName: z.string().min(1).optional(),
  assignmentType: z.enum(["lab_report", "essay", "project_report", "assignment", "thesis_chapter"]).optional(),
  academicYear: z.string().min(4).optional(),
});

router.post(
  "/templates",
  requireAuth,
  requireRole("professor"),
  upload.single("file") as unknown as RequestHandler,
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      if (!req.file) throw new AppError(400, "NO_FILE", "No file uploaded");
      const body = req.body as { subjectName?: string; assignmentType?: string; academicYear?: string };
      if (!body.subjectName) throw new AppError(400, "MISSING_FIELD", "subjectName is required");
      if (!body.assignmentType) throw new AppError(400, "MISSING_FIELD", "assignmentType is required");
      if (!body.academicYear) throw new AppError(400, "MISSING_FIELD", "academicYear is required");

      const template = await uploadTemplate(
        req.user.sub,
        { buffer: req.file.buffer, mimeType: req.file.mimetype, filename: req.file.originalname },
        body.subjectName,
        body.assignmentType,
        body.academicYear,
      );
      res.status(201).json({ template });
    } catch (err) { next(err); }
  },
);

router.get("/templates", requireAuth, requireRole("professor"), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const templates = await listTemplates(req.user.sub);
    res.json({ templates });
  } catch (err) { next(err); }
});

router.put("/templates/:id", requireAuth, requireRole("professor"), validateParams(templateIdParamsSchema), validateBody(updateBodySchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { id } = req.params as z.infer<typeof templateIdParamsSchema>;
    const updates = req.body as z.infer<typeof updateBodySchema>;
    const template = await updateTemplate(req.user.sub, id, updates);
    res.json({ template });
  } catch (err) { next(err); }
});

router.delete("/templates/:id", requireAuth, requireRole("professor"), validateParams(templateIdParamsSchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { id } = req.params as z.infer<typeof templateIdParamsSchema>;
    await retireTemplate(req.user.sub, id);
    res.status(204).send();
  } catch (err) { next(err); }
});

router.get("/templates/:id/stats", requireAuth, requireRole("professor"), validateParams(templateIdParamsSchema), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { id } = req.params as z.infer<typeof templateIdParamsSchema>;
    const stats = await getTemplateStats(req.user.sub, id);
    res.json(stats);
  } catch (err) { next(err); }
});

export default router;
