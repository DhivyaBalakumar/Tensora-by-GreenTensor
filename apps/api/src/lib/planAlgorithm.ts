/**
 * planAlgorithm.ts — Pure scheduling functions for study plan generation.
 *
 * These functions contain no DB calls and are exported for property-based testing.
 *
 * Core invariant (P1):
 *   sum(unique non-revision topics across all sessions) == total topics input
 */

// ─────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────

export const MAX_TOPICS_PER_DAY = 5;
export const REVISION_BUFFER_DAYS = 2;

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface TopicInput {
  id: string;
  title: string;
  topic_type: "theory" | "lab" | "practical";
  order_index: number;
}

export interface SubjectInput {
  id: string;
  name: string;
  topics: TopicInput[];
}

export interface SessionOutput {
  subjectId: string;
  session_type: "theory" | "lab" | "revision";
  session_date: string; // YYYY-MM-DD
  topics: string[]; // topic ids (revision sessions include all topic ids as reference)
}

export interface InsufficientTimeAlert {
  subjectId: string;
  subjectName: string;
  pendingTopics: number;
  remainingDays: number;
  requiredDays: number;
}

// ─────────────────────────────────────────────
// Pure date helpers
// ─────────────────────────────────────────────

/**
 * Format a Date as YYYY-MM-DD string (UTC date, no timezone shift).
 */
export function formatDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Parse a YYYY-MM-DD string into a Date at midnight UTC.
 */
export function parseDate(s: string): Date {
  return new Date(`${s}T00:00:00Z`);
}

/**
 * Returns true if the given Date falls on a weekend (Sat or Sun) in UTC.
 */
export function isWeekend(d: Date): boolean {
  const dow = d.getUTCDay();
  return dow === 0 || dow === 6;
}

/**
 * Collect all working days (Mon–Fri) from startDate (inclusive) to endDate (exclusive).
 */
export function getWorkingDays(startDate: Date, endDate: Date): Date[] {
  const days: Date[] = [];
  const cur = new Date(startDate);
  while (cur < endDate) {
    if (!isWeekend(cur)) {
      days.push(new Date(cur));
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return days;
}

/**
 * Count working days between two dates (start inclusive, end exclusive).
 */
export function countWorkingDays(startDate: Date, endDate: Date): number {
  return getWorkingDays(startDate, endDate).length;
}

// ─────────────────────────────────────────────
// Core distribution algorithm
// ─────────────────────────────────────────────

/**
 * Distribute topics for a single subject across available working days,
 * reserving the last `revisionBuffer` days before the exam as revision sessions.
 *
 * Returns an array of SessionOutput objects (no DB calls).
 *
 * Invariant: unique topic ids in non-revision sessions == topics.length
 *
 * @param subjectId  - subject UUID
 * @param topics     - topics to distribute (sorted by order_index)
 * @param availableDays - working days from today to exam (exclusive)
 * @param revisionBuffer - number of days to reserve for revision
 */
export function distributeTopicsForSubject(
  subjectId: string,
  topics: TopicInput[],
  availableDays: Date[],
  revisionBuffer: number,
): SessionOutput[] {
  if (topics.length === 0 || availableDays.length === 0) {
    return [];
  }

  const sessions: SessionOutput[] = [];

  // Separate theory from lab/practical
  const theoryTopics = topics.filter((t) => t.topic_type === "theory");
  const labTopics = topics.filter(
    (t) => t.topic_type === "lab" || t.topic_type === "practical",
  );

  // Identify revision days: last `revisionBuffer` working days
  const revisionDays = new Set<string>();
  if (revisionBuffer > 0 && availableDays.length > 0) {
    const revStart = Math.max(0, availableDays.length - revisionBuffer);
    for (let i = revStart; i < availableDays.length; i++) {
      const d = availableDays[i];
      if (d) revisionDays.add(formatDate(d));
    }
  }

  // Study days = available days minus revision days
  const studyDays = availableDays.filter(
    (d) => !revisionDays.has(formatDate(d)),
  );

  // Helper: assign a list of topics across study days
  function assignTopics(
    topicList: TopicInput[],
    sessionType: "theory" | "lab",
  ): void {
    if (topicList.length === 0 || studyDays.length === 0) return;

    let topicIdx = 0;
    for (const day of studyDays) {
      if (topicIdx >= topicList.length) break;
      const dayTopics: string[] = [];
      while (topicIdx < topicList.length && dayTopics.length < MAX_TOPICS_PER_DAY) {
        const t = topicList[topicIdx];
        if (t) dayTopics.push(t.id);
        topicIdx++;
      }
      if (dayTopics.length > 0) {
        sessions.push({
          subjectId,
          session_type: sessionType,
          session_date: formatDate(day),
          topics: dayTopics,
        });
      }
    }

    // Overflow: if we ran out of study days but still have topics, append to last study day
    if (topicIdx < topicList.length && studyDays.length > 0) {
      const lastDay = studyDays[studyDays.length - 1];
      if (lastDay) {
        const lastDateStr = formatDate(lastDay);
        const existing = sessions.find(
          (s) => s.session_date === lastDateStr && s.session_type === sessionType && s.subjectId === subjectId,
        );
        while (topicIdx < topicList.length) {
          const t = topicList[topicIdx];
          if (t) {
            if (existing) {
              existing.topics.push(t.id);
            } else {
              sessions.push({
                subjectId,
                session_type: sessionType,
                session_date: lastDateStr,
                topics: [t.id],
              });
            }
          }
          topicIdx++;
        }
      }
    }
  }

  assignTopics(theoryTopics, "theory");
  assignTopics(labTopics, "lab");

  // Add revision sessions for revision days (include all topic ids as reference)
  const allTopicIds = topics.map((t) => t.id);
  for (const day of availableDays) {
    const dateStr = formatDate(day);
    if (revisionDays.has(dateStr)) {
      sessions.push({
        subjectId,
        session_type: "revision",
        session_date: dateStr,
        topics: allTopicIds,
      });
    }
  }

  return sessions;
}

// ─────────────────────────────────────────────
// Top-level pure plan generation
// ─────────────────────────────────────────────

/**
 * Generate a complete study plan from subjects and exam dates.
 *
 * This is the pure, DB-free version used for property-based testing.
 *
 * @param subjects   - array of subjects with their topics
 * @param examDates  - map from subjectId to exam date string (YYYY-MM-DD)
 * @param currentDate - the "today" reference date
 * @returns array of SessionOutput across all subjects
 *
 * Invariant (P1):
 *   For each subject S:
 *     count of unique topic ids in non-revision sessions for S == S.topics.length
 */
export function distributeTopics(
  subjects: SubjectInput[],
  examDates: Map<string, string>, // subjectId -> YYYY-MM-DD
  currentDate: Date,
): SessionOutput[] {
  const allSessions: SessionOutput[] = [];

  for (const subject of subjects) {
    if (subject.topics.length === 0) continue;

    const examDateStr = examDates.get(subject.id);
    const examDate = examDateStr
      ? parseDate(examDateStr)
      : new Date(currentDate.getTime() + 30 * 24 * 60 * 60 * 1000);

    const availableDays = getWorkingDays(currentDate, examDate);

    if (availableDays.length === 0) {
      // No days available — create a single revision session on currentDate
      allSessions.push({
        subjectId: subject.id,
        session_type: "revision",
        session_date: formatDate(currentDate),
        topics: subject.topics.map((t) => t.id),
      });
      continue;
    }

    const subjectSessions = distributeTopicsForSubject(
      subject.id,
      subject.topics,
      availableDays,
      REVISION_BUFFER_DAYS,
    );

    allSessions.push(...subjectSessions);
  }

  return allSessions;
}

// ─────────────────────────────────────────────
// Rescheduling pure function
// ─────────────────────────────────────────────

/**
 * Reschedule pending topics across remaining working days.
 *
 * @param pendingBySubject - map from subjectId to pending topics
 * @param subjectNames     - map from subjectId to subject name
 * @param examDates        - map from subjectId to exam date string
 * @param currentDate      - the "today" reference date
 * @returns new sessions + any InsufficientTimeAlert records
 *
 * Invariant (P1):
 *   For each subject S:
 *     pendingBySubject[S].length == count of unique topic ids in new non-revision sessions for S
 */
export function reschedulePendingTopics(
  pendingBySubject: Map<string, TopicInput[]>,
  subjectNames: Map<string, string>,
  examDates: Map<string, string>, // subjectId -> YYYY-MM-DD
  currentDate: Date,
): { sessions: SessionOutput[]; alerts: InsufficientTimeAlert[] } {
  const sessions: SessionOutput[] = [];
  const alerts: InsufficientTimeAlert[] = [];

  for (const [subjectId, pendingTopics] of pendingBySubject) {
    if (pendingTopics.length === 0) continue;

    const subjectName = subjectNames.get(subjectId) ?? "";
    const examDateStr = examDates.get(subjectId);
    const examDate = examDateStr
      ? parseDate(examDateStr)
      : new Date(currentDate.getTime() + 30 * 24 * 60 * 60 * 1000);

    const availableDays = getWorkingDays(currentDate, examDate);
    const remainingDays = availableDays.length;
    const requiredDays = Math.ceil(pendingTopics.length / MAX_TOPICS_PER_DAY);

    if (remainingDays < requiredDays) {
      alerts.push({
        subjectId,
        subjectName,
        pendingTopics: pendingTopics.length,
        remainingDays,
        requiredDays,
      });
    }

    if (availableDays.length === 0) {
      // No days left — single revision session
      sessions.push({
        subjectId,
        session_type: "revision",
        session_date: formatDate(currentDate),
        topics: pendingTopics.map((t) => t.id),
      });
      continue;
    }

    const subjectSessions = distributeTopicsForSubject(
      subjectId,
      pendingTopics,
      availableDays,
      REVISION_BUFFER_DAYS,
    );

    sessions.push(...subjectSessions);
  }

  return { sessions, alerts };
}
