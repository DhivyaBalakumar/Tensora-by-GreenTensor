/**
 * Property-Based Tests — Pretty Printer serialization round-trip
 *
 * **Validates: Requirements P2**
 *
 * P2 — Serialization Round-Trip (Pretty Printer):
 * For all valid data structures, serialize(deserialize(serialize(D))) === serialize(D)
 *
 * Test cases:
 *   1. CalendarEntrySet round-trip
 *   2. SubjectKnowledgeBase round-trip
 *   3. SustainabilityRecord round-trip
 *
 * Uses fast-check arbitraries, 100 iterations each.
 */

import * as fc from "fast-check";
import { describe, it } from "vitest";

import {
  deserializeCalendarEntrySet,
  deserializeSubjectKnowledgeBase,
  deserializeSustainabilityRecord,
  serializeCalendarEntrySet,
  serializeSubjectKnowledgeBase,
  serializeSustainabilityRecord,
} from "../prettyPrinter.js";
import type {
  CalendarEntryRecord,
  Subject,
  SustainabilityRecord,
  Topic,
} from "../prettyPrinter.js";

// ─────────────────────────────────────────────
// Arbitraries
// ─────────────────────────────────────────────

const uuidArb = fc.uuid();

const isoDateArb = fc
  .date({ min: new Date("2020-01-01"), max: new Date("2030-12-31") })
  .map((d) => d.toISOString().slice(0, 10)); // YYYY-MM-DD

const isoTimestampArb = fc
  .date({ min: new Date("2020-01-01"), max: new Date("2030-12-31") })
  .map((d) => d.toISOString());

const entryTypeArb = fc.constantFrom("exam" as const, "deadline" as const, "lab" as const);

const calendarEntryRecordArb: fc.Arbitrary<CalendarEntryRecord> = fc.record({
  id: uuidArb,
  subjectName: fc.string({ minLength: 1, maxLength: 80 }),
  entryType: entryTypeArb,
  entryDate: isoDateArb,
  corrected: fc.boolean(),
});

const topicTypeArb = fc.constantFrom(
  "theory" as const,
  "lab" as const,
  "practical" as const,
);

const topicArb: fc.Arbitrary<Topic> = fc.record({
  id: uuidArb,
  title: fc.string({ minLength: 1, maxLength: 120 }),
  topicType: topicTypeArb,
  orderIndex: fc.nat({ max: 999 }),
  chunkCount: fc.nat({ max: 50 }),
});

const subjectArb: fc.Arbitrary<Subject> = fc.record({
  id: uuidArb,
  studentId: uuidArb,
  name: fc.string({ minLength: 1, maxLength: 80 }),
  totalTopics: fc.nat({ max: 200 }),
});

const sustainabilityRecordArb: fc.Arbitrary<SustainabilityRecord> = fc.record({
  sessionId: uuidArb,
  studentId: uuidArb,
  featuresUsed: fc.array(
    fc.constantFrom("rag_query", "flashcard_gen", "summary_gen", "viva_gen"),
    { minLength: 0, maxLength: 5 },
  ),
  tokensUsed: fc.nat({ max: 100_000 }),
  carbonScore: fc.float({ min: 0, max: 1000, noNaN: true }),
  waterScore: fc.float({ min: 0, max: 1000, noNaN: true }),
  gridIntensity: fc.oneof(
    fc.constant(null),
    fc.float({ min: 0, max: 1000, noNaN: true }),
  ),
  greenMode: fc.boolean(),
  recordedAt: isoTimestampArb,
});

// ─────────────────────────────────────────────
// Helper: strip serializedAt before comparing
// ─────────────────────────────────────────────

/**
 * Parse two JSON strings and compare them ignoring the `serializedAt` field,
 * since the timestamp changes between serialize calls.
 * All other fields must be identical.
 */
function assertRoundTrip(first: string, second: string): void {
  const a = JSON.parse(first) as Record<string, unknown>;
  const b = JSON.parse(second) as Record<string, unknown>;

  // Strip serializedAt from the top-level wrapper object's inner value
  function stripTimestamp(obj: Record<string, unknown>): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (typeof value === "object" && value !== null && !Array.isArray(value)) {
        const inner = value as Record<string, unknown>;
        const { serializedAt: _ts, ...rest } = inner;
        result[key] = rest;
      } else {
        result[key] = value;
      }
    }
    return result;
  }

  const cleanA = JSON.stringify(stripTimestamp(a));
  const cleanB = JSON.stringify(stripTimestamp(b));

  if (cleanA !== cleanB) {
    throw new Error(
      `Round-trip mismatch:\nFirst:  ${cleanA}\nSecond: ${cleanB}`,
    );
  }
}

// ─────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────

describe("Pretty Printer — P2 Serialization Round-Trip", () => {
  /**
   * **Validates: Requirements P2**
   *
   * CalendarEntrySet: serialize → deserialize → re-serialize must produce
   * structurally identical output (ignoring serializedAt timestamp).
   */
  it("CalendarEntrySet: serialize(deserialize(serialize(D))) ≡ serialize(D)", () => {
    fc.assert(
      fc.property(
        uuidArb,
        fc.array(calendarEntryRecordArb, { minLength: 0, maxLength: 20 }),
        (studentId, entries) => {
          const first = serializeCalendarEntrySet(studentId, entries);
          const { studentId: sid, entries: ents } = deserializeCalendarEntrySet(first);
          const second = serializeCalendarEntrySet(sid, ents);
          assertRoundTrip(first, second);
        },
      ),
      { numRuns: 100 },
    );
  });

  /**
   * **Validates: Requirements P2**
   *
   * SubjectKnowledgeBase: serialize → deserialize → re-serialize must produce
   * structurally identical output (ignoring serializedAt timestamp).
   */
  it("SubjectKnowledgeBase: serialize(deserialize(serialize(D))) ≡ serialize(D)", () => {
    fc.assert(
      fc.property(
        subjectArb,
        fc.array(topicArb, { minLength: 0, maxLength: 30 }),
        (subject, topics) => {
          const first = serializeSubjectKnowledgeBase(subject, topics);
          const { subject: sub, topics: tops } = deserializeSubjectKnowledgeBase(first);
          const second = serializeSubjectKnowledgeBase(sub, tops);
          assertRoundTrip(first, second);
        },
      ),
      { numRuns: 100 },
    );
  });

  /**
   * **Validates: Requirements P2**
   *
   * SustainabilityRecord: serialize → deserialize → re-serialize must produce
   * structurally identical output (ignoring serializedAt timestamp).
   */
  it("SustainabilityRecord: serialize(deserialize(serialize(D))) ≡ serialize(D)", () => {
    fc.assert(
      fc.property(sustainabilityRecordArb, (record) => {
        const first = serializeSustainabilityRecord(record);
        const deserialized = deserializeSustainabilityRecord(first);
        const second = serializeSustainabilityRecord(deserialized);
        assertRoundTrip(first, second);
      }),
      { numRuns: 100 },
    );
  });
});
