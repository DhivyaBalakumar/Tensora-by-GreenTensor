/**
 * Ingestion Service — handles file upload, parsing, deduplication, and storage
 * for academic calendars and study materials.
 */

import crypto from "node:crypto";
import { v4 as uuidv4 } from "uuid";

import { query, withTransaction } from "../lib/database.js";
import { extractCalendarEntries } from "../lib/calendarExtractor.js";
import { parseImage, parsePdf, parsePptx } from "../lib/parsers.js";
import { enqueueEmbeddingJob } from "../lib/queue.js";
import { uploadToS3, virusScan } from "../lib/storage.js";
import { logger } from "../lib/logger.js";
import { AppError } from "../middleware/errorHandler.js";
import type { CalendarEntry } from "../lib/calendarExtractor.js";

// ─────────────────────────────────────────────
// DB row types
// ─────────────────────────────────────────────

interface CalendarEntryRow {
  id: string;
  student_id: string;
  subject_name: string;
  entry_type: "exam" | "deadline" | "lab";
  entry_date: string;
  corrected: boolean;
  created_at: string;
}

interface SubjectRow {
  id: string;
  student_id: string;
  name: string;
  total_topics: number;
}

interface TopicRow {
  id: string;
  subject_id: string;
  title: string;
  topic_type: "theory" | "lab" | "practical";
  order_index: number;
  content_hash: string | null;
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function sha256(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function mimeToExtension(mimeType: string): string {
  const map: Record<string, string> = {
    "application/pdf": "pdf",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/tiff": "tiff",
  };
  return map[mimeType] ?? "bin";
}

function isImageMime(mimeType: string): boolean {
  return ["image/jpeg", "image/png", "image/tiff"].includes(mimeType);
}

// ─────────────────────────────────────────────
// Calendar upload
// ─────────────────────────────────────────────

export interface UploadCalendarResult {
  jobId: string;
  entries: CalendarEntry[];
}

/**
 * Upload an academic calendar file, parse it, and return extracted entries
 * for student review. Does NOT save entries to DB yet.
 */
export async function uploadCalendar(
  studentId: string,
  buffer: Buffer,
  mimeType: string,
  filename: string,
): Promise<UploadCalendarResult> {
  // 1. Virus scan
  const scanResult = await virusScan(buffer);
  if (!scanResult.clean) {
    throw new AppError(422, "VIRUS_DETECTED", `File rejected: ${scanResult.threat ?? "threat detected"}`);
  }

  // 2. Upload to S3
  const ext = mimeToExtension(mimeType);
  const s3Key = `calendars/${studentId}/${uuidv4()}-${filename}.${ext}`;
  await uploadToS3(buffer, s3Key, mimeType);

  // 3. Parse content
  let text: string;
  if (mimeType === "application/pdf") {
    const parsed = await parsePdf(buffer);
    text = parsed.text;
  } else if (isImageMime(mimeType)) {
    const parsed = await parseImage(buffer, mimeType);
    text = parsed.text;
  } else {
    throw new AppError(422, "UNSUPPORTED_FILE_TYPE", "Calendar must be a PDF or image file");
  }

  // 4. Extract calendar entries
  const entries = extractCalendarEntries(text);

  logger.info({ studentId, s3Key, entriesFound: entries.length }, "Calendar uploaded and parsed");

  return {
    jobId: uuidv4(),
    entries,
  };
}

// ─────────────────────────────────────────────
// Calendar confirm
// ─────────────────────────────────────────────

export interface ConfirmedCalendarEntry {
  id: string;
  studentId: string;
  subjectName: string;
  entryType: "exam" | "deadline" | "lab";
  entryDate: string;
  corrected: boolean;
}

/**
 * Delete existing calendar entries for a student and insert confirmed entries.
 */
export async function confirmCalendar(
  studentId: string,
  entries: CalendarEntry[],
): Promise<ConfirmedCalendarEntry[]> {
  return withTransaction(async (client) => {
    // Delete existing entries
    await client.query(
      "DELETE FROM calendar_entries WHERE student_id = $1",
      [studentId],
    );

    if (entries.length === 0) {
      return [];
    }

    // Bulk insert
    const values: unknown[] = [];
    const placeholders: string[] = [];
    let idx = 1;

    for (const entry of entries) {
      placeholders.push(`($${idx++}, $${idx++}, $${idx++}, $${idx++})`);
      values.push(studentId, entry.subjectName, entry.entryType, entry.entryDate);
    }

    const result = await client.query<CalendarEntryRow>(
      `INSERT INTO calendar_entries (student_id, subject_name, entry_type, entry_date)
       VALUES ${placeholders.join(", ")}
       RETURNING id, student_id, subject_name, entry_type, entry_date, corrected, created_at`,
      values,
    );

    return result.rows.map((row) => ({
      id: row.id,
      studentId: row.student_id,
      subjectName: row.subject_name,
      entryType: row.entry_type,
      entryDate: row.entry_date,
      corrected: row.corrected,
    }));
  });
}

// ─────────────────────────────────────────────
// Get calendar entries
// ─────────────────────────────────────────────

export async function getCalendarEntries(
  studentId: string,
): Promise<ConfirmedCalendarEntry[]> {
  const rows = await query<CalendarEntryRow>(
    `SELECT id, student_id, subject_name, entry_type, entry_date, corrected, created_at
     FROM calendar_entries
     WHERE student_id = $1
     ORDER BY entry_date ASC`,
    [studentId],
  );

  return rows.map((row) => ({
    id: row.id,
    studentId: row.student_id,
    subjectName: row.subject_name,
    entryType: row.entry_type,
    entryDate: row.entry_date,
    corrected: row.corrected,
  }));
}

// ─────────────────────────────────────────────
// Update calendar entry
// ─────────────────────────────────────────────

export interface CalendarEntryUpdates {
  subjectName?: string | undefined;
  entryType?: "exam" | "deadline" | "lab" | undefined;
  entryDate?: string | undefined;
}

export async function updateCalendarEntry(
  studentId: string,
  entryId: string,
  updates: CalendarEntryUpdates,
): Promise<ConfirmedCalendarEntry> {
  const setClauses: string[] = ["corrected = TRUE"];
  const values: unknown[] = [];
  let idx = 1;

  if (updates.subjectName !== undefined) {
    setClauses.push(`subject_name = $${idx++}`);
    values.push(updates.subjectName);
  }
  if (updates.entryType !== undefined) {
    setClauses.push(`entry_type = $${idx++}`);
    values.push(updates.entryType);
  }
  if (updates.entryDate !== undefined) {
    setClauses.push(`entry_date = $${idx++}`);
    values.push(updates.entryDate);
  }

  values.push(entryId, studentId);

  const rows = await query<CalendarEntryRow>(
    `UPDATE calendar_entries
     SET ${setClauses.join(", ")}
     WHERE id = $${idx++} AND student_id = $${idx++}
     RETURNING id, student_id, subject_name, entry_type, entry_date, corrected, created_at`,
    values,
  );

  const row = rows[0];
  if (!row) {
    throw new AppError(404, "ENTRY_NOT_FOUND", "Calendar entry not found");
  }

  return {
    id: row.id,
    studentId: row.student_id,
    subjectName: row.subject_name,
    entryType: row.entry_type,
    entryDate: row.entry_date,
    corrected: row.corrected,
  };
}

// ─────────────────────────────────────────────
// Material upload
// ─────────────────────────────────────────────

export interface UploadMaterialResult {
  subjectId: string;
  topicsAdded: number;
  outline: TopicOutlineItem[];
}

export interface TopicOutlineItem {
  id: string;
  title: string;
  topicType: "theory" | "lab" | "practical";
  orderIndex: number;
}

/**
 * Upload a study material file, parse it, deduplicate topics, and enqueue embedding jobs.
 */
export async function uploadMaterial(
  studentId: string,
  subjectId: string | null,
  subjectName: string,
  buffer: Buffer,
  mimeType: string,
  filename: string,
): Promise<UploadMaterialResult> {
  // 1. Virus scan
  const scanResult = await virusScan(buffer);
  if (!scanResult.clean) {
    throw new AppError(422, "VIRUS_DETECTED", `File rejected: ${scanResult.threat ?? "threat detected"}`);
  }

  // 2. Upload to S3
  const ext = mimeToExtension(mimeType);
  const s3Key = `materials/${studentId}/${uuidv4()}-${filename}.${ext}`;
  await uploadToS3(buffer, s3Key, mimeType);

  // 3. Parse content
  let parsedSections: Array<{ title: string; content: string; pageOrSlide: number }>;
  let fullText: string;

  if (mimeType === "application/pdf") {
    const parsed = await parsePdf(buffer);
    parsedSections = parsed.sections;
    fullText = parsed.text;
  } else if (
    mimeType === "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  ) {
    const parsed = await parsePptx(buffer);
    parsedSections = parsed.sections;
    fullText = parsed.text;
  } else if (isImageMime(mimeType)) {
    const parsed = await parseImage(buffer, mimeType);
    parsedSections = parsed.sections;
    fullText = parsed.text;
  } else {
    throw new AppError(422, "UNSUPPORTED_FILE_TYPE", "Material must be a PDF, PPTX, or image file");
  }

  // 4. Upsert subject
  const resolvedSubjectId = await withTransaction(async (client) => {
    if (subjectId) {
      // Verify subject belongs to student
      const existing = await client.query<SubjectRow>(
        "SELECT id FROM subjects WHERE id = $1 AND student_id = $2",
        [subjectId, studentId],
      );
      if (existing.rows.length === 0) {
        throw new AppError(404, "SUBJECT_NOT_FOUND", "Subject not found");
      }
      return subjectId;
    }

    // Upsert by name
    const upsert = await client.query<SubjectRow>(
      `INSERT INTO subjects (student_id, name)
       VALUES ($1, $2)
       ON CONFLICT (student_id, name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [studentId, subjectName],
    );
    return upsert.rows[0]!.id;
  });

  // 5. Deduplicate and insert topics
  const newTopicIds: string[] = [];
  let topicsAdded = 0;

  await withTransaction(async (client) => {
    // Get existing topic hashes for this subject
    const existingRows = await client.query<{ content_hash: string }>(
      "SELECT content_hash FROM topics WHERE subject_id = $1 AND content_hash IS NOT NULL",
      [resolvedSubjectId],
    );
    const existingHashes = new Set(existingRows.rows.map((r) => r.content_hash));

    // Get current max order_index
    const maxOrderResult = await client.query<{ max: number | null }>(
      "SELECT MAX(order_index) as max FROM topics WHERE subject_id = $1",
      [resolvedSubjectId],
    );
    let orderIndex = (maxOrderResult.rows[0]?.max ?? -1) + 1;

    for (const section of parsedSections) {
      const contentToHash = `${section.title}\n${section.content}`;
      const hash = sha256(contentToHash);

      // Skip duplicate content
      if (existingHashes.has(hash)) {
        logger.debug({ hash, title: section.title }, "Skipping duplicate topic");
        continue;
      }

      existingHashes.add(hash);

      // Determine topic type from title heuristic
      const topicType = detectTopicType(section.title);

      const inserted = await client.query<TopicRow>(
        `INSERT INTO topics (subject_id, title, content_chunks, topic_type, order_index, content_hash)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [
          resolvedSubjectId,
          section.title || `Section ${orderIndex + 1}`,
          JSON.stringify([{ text: section.content, pageOrSlide: section.pageOrSlide }]),
          topicType,
          orderIndex,
          hash,
        ],
      );

      const topicId = inserted.rows[0]?.id;
      if (topicId) {
        newTopicIds.push(topicId);
        topicsAdded++;
        orderIndex++;
      }
    }

    // Update total_topics count
    await client.query(
      `UPDATE subjects
       SET total_topics = (SELECT COUNT(*) FROM topics WHERE subject_id = $1)
       WHERE id = $1`,
      [resolvedSubjectId],
    );
  });

  // 6. Enqueue embedding jobs for new topics
  for (const topicId of newTopicIds) {
    await enqueueEmbeddingJob(topicId, resolvedSubjectId, studentId);
  }

  // 7. Fetch outline
  const outline = await getMaterialOutline(studentId, resolvedSubjectId);

  logger.info(
    { studentId, subjectId: resolvedSubjectId, topicsAdded, s3Key },
    "Material uploaded and processed",
  );

  return {
    subjectId: resolvedSubjectId,
    topicsAdded,
    outline,
  };
}

// ─────────────────────────────────────────────
// Get material outline
// ─────────────────────────────────────────────

export async function getMaterialOutline(
  studentId: string,
  subjectId: string,
): Promise<TopicOutlineItem[]> {
  // Verify subject belongs to student
  const subjects = await query<SubjectRow>(
    "SELECT id FROM subjects WHERE id = $1 AND student_id = $2",
    [subjectId, studentId],
  );
  if (subjects.length === 0) {
    throw new AppError(404, "SUBJECT_NOT_FOUND", "Subject not found");
  }

  const rows = await query<TopicRow>(
    `SELECT id, title, topic_type, order_index
     FROM topics
     WHERE subject_id = $1
     ORDER BY order_index ASC`,
    [subjectId],
  );

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    topicType: row.topic_type,
    orderIndex: row.order_index,
  }));
}

// ─────────────────────────────────────────────
// Delete subject
// ─────────────────────────────────────────────

export async function deleteSubject(
  studentId: string,
  subjectId: string,
): Promise<void> {
  const result = await query<{ id: string }>(
    `DELETE FROM subjects WHERE id = $1 AND student_id = $2 RETURNING id`,
    [subjectId, studentId],
  );
  if (result.length === 0) {
    throw new AppError(404, "SUBJECT_NOT_FOUND", "Subject not found");
  }
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function detectTopicType(title: string): "theory" | "lab" | "practical" {
  const lower = title.toLowerCase();
  if (/\b(lab|laboratory|experiment)\b/.test(lower)) return "lab";
  if (/\b(practical|workshop|exercise|tutorial)\b/.test(lower)) return "practical";
  return "theory";
}
