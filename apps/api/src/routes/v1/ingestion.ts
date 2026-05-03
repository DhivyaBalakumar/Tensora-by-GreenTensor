/**
 * Ingestion routes — file upload and calendar/material management.
 *
 * POST   /calendar          — upload academic calendar (multipart/form-data, field: "file")
 * GET    /calendar          — get extracted calendar entries
 * PUT    /calendar/:entryId — update/correct a calendar entry
 * POST   /calendar/confirm  — confirm extracted entries (save to DB)
 * POST   /materials         — upload study material (multipart/form-data, fields: "file", "subjectName")
 * GET    /materials/:subjectId — get subject knowledge base outline
 * DELETE /materials/:subjectId — remove a subject and all its topics
 */

import type { RequestHandler } from "express";
import multer from "multer";
import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateBody, validateParams } from "../../middleware/validate.js";
import {
  confirmCalendar,
  deleteSubject,
  getCalendarEntries,
  getMaterialOutline,
  updateCalendarEntry,
  uploadCalendar,
  uploadMaterial,
  type CalendarEntryUpdates,
} from "../../services/ingestion.service.js";
import { env } from "../../config/env.js";

const router = Router();

// ─────────────────────────────────────────────
// Multer — memory storage
// ─────────────────────────────────────────────

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_FILE_SIZE_MB * 1024 * 1024,
  },
});

const calendarUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.CALENDAR_MAX_FILE_SIZE_MB * 1024 * 1024,
  },
});

// ─────────────────────────────────────────────
// Magic byte validation
// ─────────────────────────────────────────────

type AllowedMimeType =
  | "application/pdf"
  | "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  | "image/jpeg"
  | "image/png"
  | "image/tiff";

function detectMimeType(buffer: Buffer): AllowedMimeType | null {
  if (buffer.length < 4) return null;

  const b0 = buffer[0]!;
  const b1 = buffer[1]!;
  const b2 = buffer[2]!;
  const b3 = buffer[3]!;

  // PDF: %PDF (0x25 0x50 0x44 0x46)
  if (b0 === 0x25 && b1 === 0x50 && b2 === 0x44 && b3 === 0x46) {
    return "application/pdf";
  }

  // PPTX / ZIP: PK header (0x50 0x4B 0x03 0x04)
  if (b0 === 0x50 && b1 === 0x4b && b2 === 0x03 && b3 === 0x04) {
    return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  }

  // JPEG: 0xFF 0xD8 0xFF
  if (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) {
    return "image/jpeg";
  }

  // PNG: 0x89 0x50 0x4E 0x47
  if (b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47) {
    return "image/png";
  }

  // TIFF: little-endian (0x49 0x49) or big-endian (0x4D 0x4D)
  if ((b0 === 0x49 && b1 === 0x49) || (b0 === 0x4d && b1 === 0x4d)) {
    return "image/tiff";
  }

  return null;
}

// ─────────────────────────────────────────────
// Zod schemas
// ─────────────────────────────────────────────

const confirmCalendarBodySchema = z.object({
  entries: z.array(
    z.object({
      subjectName: z.string().min(1),
      entryType: z.enum(["exam", "deadline", "lab"]),
      entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "entryDate must be YYYY-MM-DD"),
    }),
  ),
});

const updateCalendarEntryBodySchema = z.object({
  subjectName: z.string().min(1).optional(),
  entryType: z.enum(["exam", "deadline", "lab"]).optional(),
  entryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "entryDate must be YYYY-MM-DD")
    .optional(),
});

const entryIdParamsSchema = z.object({
  entryId: z.string().uuid("entryId must be a valid UUID"),
});

const subjectIdParamsSchema = z.object({
  subjectId: z.string().uuid("subjectId must be a valid UUID"),
});

// ─────────────────────────────────────────────
// POST /calendar — upload academic calendar
// ─────────────────────────────────────────────

router.post(
  "/calendar",
  requireAuth,
  calendarUpload.single("file") as unknown as RequestHandler,
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      if (!req.file) throw new AppError(400, "NO_FILE", "No file uploaded");

      const mimeType = detectMimeType(req.file.buffer);
      if (!mimeType) {
        throw new AppError(
          422,
          "INVALID_FILE_TYPE",
          "File type not supported. Calendar must be a PDF or image (JPEG, PNG, TIFF).",
        );
      }

      // Calendar only accepts PDF or images
      if (
        mimeType !== "application/pdf" &&
        mimeType !== "image/jpeg" &&
        mimeType !== "image/png" &&
        mimeType !== "image/tiff"
      ) {
        throw new AppError(
          422,
          "INVALID_FILE_TYPE",
          "Calendar must be a PDF or image file",
        );
      }

      const result = await uploadCalendar(
        req.user.sub,
        req.file.buffer,
        mimeType,
        req.file.originalname,
      );

      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /calendar — get calendar entries
// ─────────────────────────────────────────────

router.get("/calendar", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const entries = await getCalendarEntries(req.user.sub);
    res.json({ entries });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────
// POST /calendar/confirm — confirm extracted entries
// ─────────────────────────────────────────────

router.post(
  "/calendar/confirm",
  requireAuth,
  validateBody(confirmCalendarBodySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { entries } = req.body as z.infer<typeof confirmCalendarBodySchema>;
      const saved = await confirmCalendar(req.user.sub, entries);
      res.status(201).json({ entries: saved });
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// PUT /calendar/:entryId — update a calendar entry
// ─────────────────────────────────────────────

router.put(
  "/calendar/:entryId",
  requireAuth,
  validateParams(entryIdParamsSchema),
  validateBody(updateCalendarEntryBodySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { entryId } = req.params as z.infer<typeof entryIdParamsSchema>;
      const updates = req.body as z.infer<typeof updateCalendarEntryBodySchema>;
      const updated = await updateCalendarEntry(req.user.sub, entryId, updates as CalendarEntryUpdates);
      res.json({ entry: updated });
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// POST /materials — upload study material
// ─────────────────────────────────────────────

router.post(
  "/materials",
  requireAuth,
  upload.single("file") as unknown as RequestHandler,
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      if (!req.file) throw new AppError(400, "NO_FILE", "No file uploaded");

      const subjectName = (req.body as Record<string, string>)["subjectName"];
      if (!subjectName || subjectName.trim().length === 0) {
        throw new AppError(400, "MISSING_SUBJECT_NAME", "subjectName field is required");
      }

      const subjectId = (req.body as Record<string, string>)["subjectId"] ?? null;

      const mimeType = detectMimeType(req.file.buffer);
      if (!mimeType) {
        throw new AppError(
          422,
          "INVALID_FILE_TYPE",
          "File type not supported. Materials must be PDF, PPTX, or image files.",
        );
      }

      const result = await uploadMaterial(
        req.user.sub,
        subjectId,
        subjectName.trim(),
        req.file.buffer,
        mimeType,
        req.file.originalname,
      );

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /materials/:subjectId — get subject outline
// ─────────────────────────────────────────────

router.get(
  "/materials/:subjectId",
  requireAuth,
  validateParams(subjectIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { subjectId } = req.params as z.infer<typeof subjectIdParamsSchema>;
      const outline = await getMaterialOutline(req.user.sub, subjectId);
      res.json({ subjectId, outline });
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// DELETE /materials/:subjectId — remove subject
// ─────────────────────────────────────────────

router.delete(
  "/materials/:subjectId",
  requireAuth,
  validateParams(subjectIdParamsSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const { subjectId } = req.params as z.infer<typeof subjectIdParamsSchema>;
      await deleteSubject(req.user.sub, subjectId);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
);

export default router;
