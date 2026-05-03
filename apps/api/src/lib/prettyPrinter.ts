/**
 * Pretty Printer — lossless JSON serialization / deserialization for core data structures.
 *
 * All serialized outputs include:
 *   - serializedAt: ISO timestamp
 *   - version: "1"
 *
 * Supports:
 *   - CalendarEntrySet
 *   - SubjectKnowledgeBase
 *   - SustainabilityRecord
 */

import type { CalendarEntry } from "./calendarExtractor.js";

// ─────────────────────────────────────────────
// Domain types (mirrors DB schema)
// ─────────────────────────────────────────────

export interface CalendarEntryRecord {
  id: string;
  subjectName: string;
  entryType: "exam" | "deadline" | "lab";
  entryDate: string; // YYYY-MM-DD
  corrected: boolean;
}

export interface Subject {
  id: string;
  studentId: string;
  name: string;
  totalTopics: number;
}

export interface Topic {
  id: string;
  title: string;
  topicType: "theory" | "lab" | "practical";
  orderIndex: number;
  chunkCount: number;
}

export interface SustainabilityRecord {
  sessionId: string;
  studentId: string;
  featuresUsed: string[];
  tokensUsed: number;
  carbonScore: number;
  waterScore: number;
  gridIntensity: number | null;
  greenMode: boolean;
  recordedAt: string; // ISO timestamp
}

// ─────────────────────────────────────────────
// CalendarEntrySet
// ─────────────────────────────────────────────

interface CalendarEntrySetEnvelope {
  calendarEntrySet: {
    studentId: string;
    entries: CalendarEntryRecord[];
    serializedAt: string;
    version: "1";
  };
}

export function serializeCalendarEntrySet(
  studentId: string,
  entries: (CalendarEntry | CalendarEntryRecord)[],
): string {
  const envelope: CalendarEntrySetEnvelope = {
    calendarEntrySet: {
      studentId,
      entries: entries.map((e) => {
        // Normalize: CalendarEntry (no id/corrected) vs CalendarEntryRecord (has id/corrected)
        if ("id" in e) {
          return e as CalendarEntryRecord;
        }
        return {
          id: "",
          subjectName: e.subjectName,
          entryType: e.entryType,
          entryDate: e.entryDate,
          corrected: false,
        };
      }),
      serializedAt: new Date().toISOString(),
      version: "1",
    },
  };
  return JSON.stringify(envelope);
}

export function deserializeCalendarEntrySet(json: string): {
  studentId: string;
  entries: CalendarEntryRecord[];
} {
  const parsed = JSON.parse(json) as CalendarEntrySetEnvelope;
  const { studentId, entries } = parsed.calendarEntrySet;
  return { studentId, entries };
}

// ─────────────────────────────────────────────
// SubjectKnowledgeBase
// ─────────────────────────────────────────────

interface SubjectKnowledgeBaseEnvelope {
  subjectKnowledgeBase: {
    subjectId: string;
    subjectName: string;
    studentId: string;
    topics: Topic[];
    totalTopics: number;
    serializedAt: string;
    version: "1";
  };
}

export function serializeSubjectKnowledgeBase(
  subject: Subject,
  topics: Topic[],
): string {
  const envelope: SubjectKnowledgeBaseEnvelope = {
    subjectKnowledgeBase: {
      subjectId: subject.id,
      subjectName: subject.name,
      studentId: subject.studentId,
      topics,
      totalTopics: subject.totalTopics,
      serializedAt: new Date().toISOString(),
      version: "1",
    },
  };
  return JSON.stringify(envelope);
}

export function deserializeSubjectKnowledgeBase(json: string): {
  subject: Subject;
  topics: Topic[];
} {
  const parsed = JSON.parse(json) as SubjectKnowledgeBaseEnvelope;
  const { subjectId, subjectName, studentId, topics, totalTopics } =
    parsed.subjectKnowledgeBase;
  return {
    subject: {
      id: subjectId,
      studentId,
      name: subjectName,
      totalTopics,
    },
    topics,
  };
}

// ─────────────────────────────────────────────
// SustainabilityRecord
// ─────────────────────────────────────────────

interface SustainabilityRecordEnvelope {
  sustainabilityRecord: SustainabilityRecord & {
    serializedAt: string;
    version: "1";
  };
}

export function serializeSustainabilityRecord(
  record: SustainabilityRecord,
): string {
  const envelope: SustainabilityRecordEnvelope = {
    sustainabilityRecord: {
      ...record,
      serializedAt: new Date().toISOString(),
      version: "1",
    },
  };
  return JSON.stringify(envelope);
}

export function deserializeSustainabilityRecord(
  json: string,
): SustainabilityRecord {
  const parsed = JSON.parse(json) as SustainabilityRecordEnvelope;
  const { serializedAt: _serializedAt, version: _version, ...record } =
    parsed.sustainabilityRecord;
  return record;
}

// ─────────────────────────────────────────────
// EditorDocument
// ─────────────────────────────────────────────

export interface EditorDocumentRecord {
  documentId: string;
  ownerId: string;
  title: string;
  reportType: string;
  citationStyle: string;
  contentHash: string; // SHA-256 of contentLatex
  collaboratorCount: number;
}

interface EditorDocumentEnvelope {
  editorDocument: EditorDocumentRecord & {
    serializedAt: string;
    version: "1";
  };
}

export function serializeEditorDocument(doc: EditorDocumentRecord): string {
  const envelope: EditorDocumentEnvelope = {
    editorDocument: {
      ...doc,
      serializedAt: new Date().toISOString(),
      version: "1",
    },
  };
  return JSON.stringify(envelope);
}

export function deserializeEditorDocument(json: string): EditorDocumentRecord {
  const parsed = JSON.parse(json) as EditorDocumentEnvelope;
  const { serializedAt: _ts, version: _v, ...doc } = parsed.editorDocument;
  return doc;
}
