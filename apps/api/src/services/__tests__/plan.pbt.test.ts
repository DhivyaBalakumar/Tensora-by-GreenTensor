/**
 * Property-Based Tests — Study Plan Invariants
 *
 * **Validates: Requirements P1**
 *
 * P1 — Study Plan Topic-Count Invariant:
 * For any valid study plan, the total number of topics assigned across all
 * non-revision sessions must equal the total number of topics in the subject
 * knowledge base, both before and after any rescheduling operation.
 *
 * Test 1 (14.1 — generation):
 *   For arbitrary subjects with 1–20 topics and exam dates 7–90 days from now,
 *   sum(unique topic ids in non-revision sessions) == sum(subject.topics.length)
 *
 * Test 2 (14.1 — rescheduling):
 *   Take a generated plan, mark a random subset of sessions complete,
 *   run rescheduling. Assert: pendingTopics before == sum of new non-revision session topic counts.
 *
 * Test 3 (14.2):
 *   For any generated plan, no topic appears in more than one non-revision session
 *   for the same subject on the same calendar date.
 *
 * Uses fast-check arbitraries, no DB calls — tests the pure planAlgorithm functions.
 */

import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  distributeTopics,
  formatDate,
  reschedulePendingTopics,
  type SessionOutput,
  type SubjectInput,
  type TopicInput,
} from "../../lib/planAlgorithm.js";

// ─────────────────────────────────────────────
// Arbitraries
// ─────────────────────────────────────────────

/** Generate a simple UUID-like string (deterministic, unique per index) */
function makeId(prefix: string, index: number): string {
  const hex = index.toString(16).padStart(8, "0");
  return `${prefix}-${hex}-0000-0000-000000000000`;
}

const topicTypeArb = fc.constantFrom(
  "theory" as const,
  "lab" as const,
  "practical" as const,
);

/** Generate a single topic with a unique id based on its index */
function topicArb(subjectIndex: number): fc.Arbitrary<TopicInput> {
  return fc.record({
    id: fc.nat({ max: 9999 }).map((n) => makeId(`t${subjectIndex}`, n)),
    title: fc.string({ minLength: 1, maxLength: 60 }),
    topic_type: topicTypeArb,
    order_index: fc.nat({ max: 999 }),
  });
}

/** Generate a subject with 1–20 unique topics */
function subjectArb(index: number): fc.Arbitrary<SubjectInput> {
  return fc
    .array(topicArb(index), { minLength: 1, maxLength: 20 })
    .map((rawTopics) => {
      // Deduplicate topic ids within a subject
      const seen = new Set<string>();
      const topics: TopicInput[] = [];
      for (const t of rawTopics) {
        if (!seen.has(t.id)) {
          seen.add(t.id);
          topics.push({ ...t, order_index: topics.length });
        }
      }
      return {
        id: makeId("s", index),
        name: `Subject ${index}`,
        topics,
      };
    });
}

/** Generate 1–5 subjects */
const subjectsArb: fc.Arbitrary<SubjectInput[]> = fc
  .array(fc.nat({ max: 4 }), { minLength: 1, maxLength: 5 })
  .chain((indices) => {
    const uniqueIndices = [...new Set(indices)];
    return fc.tuple(...uniqueIndices.map((i) => subjectArb(i)));
  })
  .map((subjects) => subjects as SubjectInput[]);

/** Generate an exam date 7–90 days from a reference date */
function examDateArb(referenceDate: Date): fc.Arbitrary<string> {
  return fc.integer({ min: 7, max: 90 }).map((daysAhead) => {
    const d = new Date(referenceDate.getTime() + daysAhead * 24 * 60 * 60 * 1000);
    return formatDate(d);
  });
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

/**
 * Count unique topic ids across all non-revision sessions for a given subject.
 */
function countUniqueNonRevisionTopics(
  sessions: SessionOutput[],
  subjectId: string,
): number {
  const seen = new Set<string>();
  for (const s of sessions) {
    if (s.subjectId === subjectId && s.session_type !== "revision") {
      for (const tid of s.topics) {
        seen.add(tid);
      }
    }
  }
  return seen.size;
}

/**
 * Build an examDates map from subjects and an arbitrary exam date generator.
 */
function buildExamDates(
  subjects: SubjectInput[],
  examDateStrings: string[],
): Map<string, string> {
  const map = new Map<string, string>();
  for (let i = 0; i < subjects.length; i++) {
    const subject = subjects[i];
    const dateStr = examDateStrings[i];
    if (subject && dateStr) {
      map.set(subject.id, dateStr);
    }
  }
  return map;
}

// ─────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────

describe("Study Plan — P1 Topic-Count Invariant", () => {
  /**
   * **Validates: Requirements P1**
   *
   * Test 1 (14.1 — generation):
   * For any valid set of subjects and exam dates, the total number of unique
   * topic ids in non-revision sessions must equal the total number of topics
   * across all subjects.
   */
  it(
    "14.1 generation: sum(unique non-revision topic ids) == sum(subject.topics.length)",
    () => {
      const currentDate = new Date("2025-01-06T00:00:00Z"); // Monday

      fc.assert(
        fc.property(
          subjectsArb,
          (subjects) => {
            // Give each subject an exam date 14–60 days from now
            const examDates = new Map<string, string>();
            subjects.forEach((s, i) => {
              const daysAhead = 14 + (i * 7) % 47;
              const d = new Date(currentDate.getTime() + daysAhead * 24 * 60 * 60 * 1000);
              examDates.set(s.id, formatDate(d));
            });

            const sessions = distributeTopics(subjects, examDates, currentDate);

            for (const subject of subjects) {
              const expectedCount = subject.topics.length;
              const actualCount = countUniqueNonRevisionTopics(sessions, subject.id);

              if (actualCount !== expectedCount) {
                throw new Error(
                  `Subject ${subject.id}: expected ${expectedCount} unique topics in non-revision sessions, got ${actualCount}`,
                );
              }
            }
          },
        ),
        { numRuns: 200 },
      );
    },
  );

  /**
   * **Validates: Requirements P1**
   *
   * Test 2 (14.1 — rescheduling):
   * After marking a random subset of sessions complete and rescheduling,
   * the count of pending topics before rescheduling must equal the count of
   * unique topic ids in new non-revision sessions.
   */
  it(
    "14.1 rescheduling: pendingTopics before == sum of new non-revision session topic counts",
    () => {
      const currentDate = new Date("2025-01-06T00:00:00Z"); // Monday

      fc.assert(
        fc.property(
          subjectsArb,
          fc.float({ min: 0, max: 1, noNaN: true }), // fraction of sessions to mark complete
          (subjects, completeFraction) => {
            // Build exam dates
            const examDates = new Map<string, string>();
            subjects.forEach((s, i) => {
              const daysAhead = 21 + (i * 7) % 40;
              const d = new Date(currentDate.getTime() + daysAhead * 24 * 60 * 60 * 1000);
              examDates.set(s.id, formatDate(d));
            });

            // Generate initial plan
            const initialSessions = distributeTopics(subjects, examDates, currentDate);

            // Mark a random subset of non-revision sessions as "complete"
            const nonRevisionSessions = initialSessions.filter(
              (s) => s.session_type !== "revision",
            );
            const completeCount = Math.floor(nonRevisionSessions.length * completeFraction);
            const completedSessionIndices = new Set(
              nonRevisionSessions.slice(0, completeCount).map((_, i) => i),
            );

            // Collect pending topics per subject (from incomplete non-revision sessions)
            const pendingBySubject = new Map<string, Map<string, TopicInput>>();
            let totalPendingBefore = 0;

            for (let i = 0; i < nonRevisionSessions.length; i++) {
              const session = nonRevisionSessions[i];
              if (!session) continue;
              if (completedSessionIndices.has(i)) continue; // skip completed

              const subjectId = session.subjectId;
              if (!pendingBySubject.has(subjectId)) {
                pendingBySubject.set(subjectId, new Map());
              }
              const subjectMap = pendingBySubject.get(subjectId)!;

              // Find topic details from subjects
              const subject = subjects.find((s) => s.id === subjectId);
              if (!subject) continue;

              for (const topicId of session.topics) {
                if (!subjectMap.has(topicId)) {
                  const topic = subject.topics.find((t) => t.id === topicId);
                  if (topic) {
                    subjectMap.set(topicId, topic);
                  }
                }
              }
            }

            // Count total pending topics before rescheduling
            for (const [, topicMap] of pendingBySubject) {
              totalPendingBefore += topicMap.size;
            }

            // Convert to TopicInput arrays
            const pendingTopicsMap = new Map<string, TopicInput[]>();
            for (const [subjectId, topicMap] of pendingBySubject) {
              pendingTopicsMap.set(subjectId, [...topicMap.values()]);
            }

            // Build subject names map
            const subjectNames = new Map<string, string>();
            for (const s of subjects) {
              subjectNames.set(s.id, s.name);
            }

            // Reschedule
            const { sessions: newSessions } = reschedulePendingTopics(
              pendingTopicsMap,
              subjectNames,
              examDates,
              currentDate,
            );

            // Count unique non-revision topics after rescheduling
            let totalAfter = 0;
            for (const [subjectId, topicList] of pendingTopicsMap) {
              const uniqueAfter = countUniqueNonRevisionTopics(newSessions, subjectId);
              totalAfter += uniqueAfter;

              // Per-subject invariant
              if (uniqueAfter !== topicList.length) {
                throw new Error(
                  `Subject ${subjectId}: pending before=${topicList.length}, unique non-revision after=${uniqueAfter}`,
                );
              }
            }

            // Global invariant
            if (totalAfter !== totalPendingBefore) {
              throw new Error(
                `Global: pendingBefore=${totalPendingBefore}, uniqueNonRevisionAfter=${totalAfter}`,
              );
            }
          },
        ),
        { numRuns: 150 },
      );
    },
  );
});

describe("Study Plan — P1 No Duplicate Topics Per Subject Per Day", () => {
  /**
   * **Validates: Requirements P1 (14.2)**
   *
   * Test 3 (14.2):
   * For any generated plan, no topic appears in more than one non-revision
   * session for the same subject on the same calendar date.
   */
  it(
    "14.2: no topic appears in more than one non-revision session for the same subject on the same date",
    () => {
      const currentDate = new Date("2025-01-06T00:00:00Z"); // Monday

      fc.assert(
        fc.property(
          subjectsArb,
          (subjects) => {
            const examDates = new Map<string, string>();
            subjects.forEach((s, i) => {
              const daysAhead = 14 + (i * 7) % 47;
              const d = new Date(currentDate.getTime() + daysAhead * 24 * 60 * 60 * 1000);
              examDates.set(s.id, formatDate(d));
            });

            const sessions = distributeTopics(subjects, examDates, currentDate);

            // For each (subjectId, date) pair, collect all topic ids from non-revision sessions
            const topicsBySubjectDate = new Map<string, Set<string>>();

            for (const session of sessions) {
              if (session.session_type === "revision") continue;

              const key = `${session.subjectId}::${session.session_date}`;
              if (!topicsBySubjectDate.has(key)) {
                topicsBySubjectDate.set(key, new Set());
              }
              const existing = topicsBySubjectDate.get(key)!;

              for (const topicId of session.topics) {
                if (existing.has(topicId)) {
                  throw new Error(
                    `Topic ${topicId} appears in more than one non-revision session ` +
                      `for subject ${session.subjectId} on date ${session.session_date}`,
                  );
                }
                existing.add(topicId);
              }
            }
          },
        ),
        { numRuns: 200 },
      );
    },
  );
});
