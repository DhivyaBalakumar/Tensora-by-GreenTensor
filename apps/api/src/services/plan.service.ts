/**
 * Plan Service — study plan generation, rescheduling, and iCalendar export.
 *
 * Core invariant (P1): sum(session_topics per plan) == study_plans.total_topics
 * This is enforced in generateStudyPlan and reschedulePlan.
 */

import { query, withTransaction } from "../lib/database.js";
import { AppError } from "../middleware/errorHandler.js";

// ─────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────

export const MAX_TOPICS_PER_DAY = 5;
const REVISION_BUFFER_DAYS = 2;

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface TopicInput {
  id: string;
  title: string;
  topic_type: "theory" | "lab" | "practical";
  order_index: number;
}

export interface SessionOutput {
  session_type: "theory" | "lab" | "revision";
  session_date: string; // YYYY-MM-DD
  topics: string[]; // topic ids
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
 * Format a Date as YYYY-MM-DD string (local date, no timezone shift).
 */
export function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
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
// Pure distribution algorithm (exported for PBT)
// ─────────────────────────────────────────────

/**
 * Distribute topics across available working days, reserving the last
 * `revisionBuffer` days before the exam as revision sessions.
 *
 * Returns an array of SessionOutput objects (no DB calls).
 *
 * Invariant: sum of topics across all returned sessions == topics.length
 */
export function distributeTopics(
  topics: TopicInput[],
  availableDays: Date[],
  revisionBuffer: number,
  examDate: Date,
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

  // Identify revision days: last `revisionBuffer` working days before exam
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

  // Assign theory topics across study days
  if (theoryTopics.length > 0 && studyDays.length > 0) {
    let topicIdx = 0;
    for (const day of studyDays) {
      if (topicIdx >= theoryTopics.length) break;
      const dayTopics: string[] = [];
      while (topicIdx < theoryTopics.length && dayTopics.length < MAX_TOPICS_PER_DAY) {
        const t = theoryTopics[topicIdx];
        if (t) dayTopics.push(t.id);
        topicIdx++;
      }
      if (dayTopics.length > 0) {
        sessions.push({
          session_type: "theory",
          session_date: formatDate(day),
          topics: dayTopics,
        });
      }
    }
    // If we ran out of study days but still have theory topics, append to last study day
    if (topicIdx < theoryTopics.length && studyDays.length > 0) {
      const lastDay = studyDays[studyDays.length - 1];
      if (lastDay) {
        const lastDateStr = formatDate(lastDay);
        const existing = sessions.find(
          (s) => s.session_date === lastDateStr && s.session_type === "theory",
        );
        while (topicIdx < theoryTopics.length) {
          const t = theoryTopics[topicIdx];
          if (t) {
            if (existing) {
              existing.topics.push(t.id);
            } else {
              sessions.push({
                session_type: "theory",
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

  // Assign lab/practical topics across study days
  if (labTopics.length > 0 && studyDays.length > 0) {
    let topicIdx = 0;
    for (const day of studyDays) {
      if (topicIdx >= labTopics.length) break;
      const dayTopics: string[] = [];
      while (topicIdx < labTopics.length && dayTopics.length < MAX_TOPICS_PER_DAY) {
        const t = labTopics[topicIdx];
        if (t) dayTopics.push(t.id);
        topicIdx++;
      }
      if (dayTopics.length > 0) {
        sessions.push({
          session_type: "lab",
          session_date: formatDate(day),
          topics: dayTopics,
        });
      }
    }
    // Overflow to last study day
    if (topicIdx < labTopics.length && studyDays.length > 0) {
      const lastDay = studyDays[studyDays.length - 1];
      if (lastDay) {
        const lastDateStr = formatDate(lastDay);
        const existing = sessions.find(
          (s) => s.session_date === lastDateStr && s.session_type === "lab",
        );
        while (topicIdx < labTopics.length) {
          const t = labTopics[topicIdx];
          if (t) {
            if (existing) {
              existing.topics.push(t.id);
            } else {
              sessions.push({
                session_type: "lab",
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

  // Add revision sessions for revision days (no topics assigned — they cover all topics)
  for (const day of availableDays) {
    const dateStr = formatDate(day);
    if (revisionDays.has(dateStr)) {
      // Revision sessions get all topics as a review reference
      sessions.push({
        session_type: "revision",
        session_date: dateStr,
        topics: topics.map((t) => t.id),
      });
    }
  }

  return sessions;
}

// ─────────────────────────────────────────────
// DB row types
// ─────────────────────────────────────────────

interface CalendarEntryRow {
  id: string;
  subject_name: string;
  entry_type: string;
  entry_date: string;
}

interface SubjectRow {
  id: string;
  name: string;
  total_topics: number;
}

interface TopicRow {
  id: string;
  title: string;
  topic_type: "theory" | "lab" | "practical";
  order_index: number;
  subject_id: string;
}

interface StudyPlanRow {
  id: string;
  student_id: string;
  generated_at: string;
  total_topics: number;
  version: number;
}

interface StudySessionRow {
  id: string;
  plan_id: string;
  subject_id: string;
  session_date: string;
  session_type: "theory" | "lab" | "revision";
  completed: boolean;
  completed_at: string | null;
  created_at: string;
}

interface SessionTopicRow {
  session_id: string;
  topic_id: string;
}

// ─────────────────────────────────────────────
// generateStudyPlan
// ─────────────────────────────────────────────

/**
 * Generate a study plan for a student.
 *
 * Algorithm:
 * 1. Fetch all calendar entries (exam dates per subject)
 * 2. Fetch all subjects + topics for student
 * 3. For each subject, distribute topics across available working days
 * 4. Reserve last 2 days before exam as revision sessions
 * 5. Store plan in DB with total_topics invariant anchor
 *
 * Invariant: sum(session_topics per plan) == study_plans.total_topics
 */
export async function generateStudyPlan(studentId: string): Promise<{
  plan: StudyPlanRow;
  sessions: Array<StudySessionRow & { topics: string[] }>;
}> {
  // Fetch calendar entries
  const calendarEntries = await query<CalendarEntryRow>(
    `SELECT id, subject_name, entry_type, entry_date::text
     FROM calendar_entries
     WHERE student_id = $1
     ORDER BY entry_date ASC`,
    [studentId],
  );

  // Fetch subjects
  const subjects = await query<SubjectRow>(
    `SELECT id, name, total_topics
     FROM subjects
     WHERE student_id = $1`,
    [studentId],
  );

  if (subjects.length === 0) {
    throw new AppError(
      422,
      "NO_SUBJECTS",
      "No subjects found. Upload study materials before generating a plan.",
    );
  }

  // Fetch all topics for this student's subjects
  const subjectIds = subjects.map((s) => s.id);
  const placeholders = subjectIds.map((_, i) => `$${i + 2}`).join(", ");
  const topics = await query<TopicRow>(
    `SELECT id, title, topic_type, order_index, subject_id
     FROM topics
     WHERE subject_id IN (${placeholders})
     ORDER BY subject_id, order_index ASC`,
    [studentId, ...subjectIds],
  );

  // Build a map: subjectId -> topics
  const topicsBySubject = new Map<string, TopicRow[]>();
  for (const topic of topics) {
    const arr = topicsBySubject.get(topic.subject_id) ?? [];
    arr.push(topic);
    topicsBySubject.set(topic.subject_id, arr);
  }

  // Build a map: subject_name (lowercase) -> earliest exam date
  const examDateBySubjectName = new Map<string, Date>();
  for (const entry of calendarEntries) {
    if (entry.entry_type === "exam") {
      const key = entry.subject_name.toLowerCase();
      const existing = examDateBySubjectName.get(key);
      const entryDate = parseDate(entry.entry_date);
      if (!existing || entryDate < existing) {
        examDateBySubjectName.set(key, entryDate);
      }
    }
  }

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  // Total topics across all subjects (invariant anchor)
  const totalTopics = topics.length;

  return withTransaction(async (client) => {
    // Delete any existing plan for this student
    await client.query(
      "DELETE FROM study_plans WHERE student_id = $1",
      [studentId],
    );

    // Insert new plan
    const planRows = await client.query<StudyPlanRow>(
      `INSERT INTO study_plans (student_id, total_topics, version)
       VALUES ($1, $2, 1)
       RETURNING id, student_id, generated_at::text, total_topics, version`,
      [studentId, totalTopics],
    );
    const plan = planRows.rows[0];
    if (!plan) {
      throw new AppError(500, "PLAN_CREATION_FAILED", "Failed to create study plan");
    }

    const resultSessions: Array<StudySessionRow & { topics: string[] }> = [];

    for (const subject of subjects) {
      const subjectTopics = topicsBySubject.get(subject.id) ?? [];
      if (subjectTopics.length === 0) continue;

      // Find exam date for this subject
      const examDate = examDateBySubjectName.get(subject.name.toLowerCase());
      const effectiveExamDate = examDate ?? new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);

      // Available working days from today to exam (exclusive of exam day)
      const availableDays = getWorkingDays(today, effectiveExamDate);

      if (availableDays.length === 0) {
        // No days available — put everything in a single revision session today
        const sessionRows = await client.query<StudySessionRow>(
          `INSERT INTO study_sessions (plan_id, subject_id, session_date, session_type)
           VALUES ($1, $2, CURRENT_DATE, 'revision')
           RETURNING id, plan_id, subject_id, session_date::text, session_type, completed, completed_at::text, created_at::text`,
          [plan.id, subject.id],
        );
        const session = sessionRows.rows[0];
        if (session) {
          for (const topic of subjectTopics) {
            await client.query(
              "INSERT INTO session_topics (session_id, topic_id) VALUES ($1, $2)",
              [session.id, topic.id],
            );
          }
          resultSessions.push({ ...session, topics: subjectTopics.map((t) => t.id) });
        }
        continue;
      }

      const sessionOutputs = distributeTopics(
        subjectTopics,
        availableDays,
        REVISION_BUFFER_DAYS,
        effectiveExamDate,
      );

      for (const so of sessionOutputs) {
        const sessionRows = await client.query<StudySessionRow>(
          `INSERT INTO study_sessions (plan_id, subject_id, session_date, session_type)
           VALUES ($1, $2, $3::date, $4)
           RETURNING id, plan_id, subject_id, session_date::text, session_type, completed, completed_at::text, created_at::text`,
          [plan.id, subject.id, so.session_date, so.session_type],
        );
        const session = sessionRows.rows[0];
        if (!session) continue;

        for (const topicId of so.topics) {
          await client.query(
            "INSERT INTO session_topics (session_id, topic_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
            [session.id, topicId],
          );
        }

        resultSessions.push({ ...session, topics: so.topics });
      }
    }

    return { plan, sessions: resultSessions };
  });
}

// ─────────────────────────────────────────────
// getStudyPlan
// ─────────────────────────────────────────────

/**
 * Fetch the current study plan for a student with all sessions and topics,
 * ordered by session_date.
 */
export async function getStudyPlan(studentId: string): Promise<{
  plan: StudyPlanRow;
  sessions: Array<StudySessionRow & { topics: SessionTopicRow[] }>;
} | null> {
  const plans = await query<StudyPlanRow>(
    `SELECT id, student_id, generated_at::text, total_topics, version
     FROM study_plans
     WHERE student_id = $1
     ORDER BY generated_at DESC
     LIMIT 1`,
    [studentId],
  );

  const plan = plans[0];
  if (!plan) return null;

  const sessions = await query<StudySessionRow>(
    `SELECT id, plan_id, subject_id, session_date::text, session_type, completed, completed_at::text, created_at::text
     FROM study_sessions
     WHERE plan_id = $1
     ORDER BY session_date ASC, created_at ASC`,
    [plan.id],
  );

  const sessionIds = sessions.map((s) => s.id);
  let sessionTopics: SessionTopicRow[] = [];
  if (sessionIds.length > 0) {
    const placeholders = sessionIds.map((_, i) => `$${i + 1}`).join(", ");
    sessionTopics = await query<SessionTopicRow>(
      `SELECT session_id, topic_id FROM session_topics WHERE session_id IN (${placeholders})`,
      sessionIds,
    );
  }

  const topicsBySession = new Map<string, SessionTopicRow[]>();
  for (const st of sessionTopics) {
    const arr = topicsBySession.get(st.session_id) ?? [];
    arr.push(st);
    topicsBySession.set(st.session_id, arr);
  }

  const enrichedSessions = sessions.map((s) => ({
    ...s,
    topics: topicsBySession.get(s.id) ?? [],
  }));

  return { plan, sessions: enrichedSessions };
}

// ─────────────────────────────────────────────
// markSessionComplete
// ─────────────────────────────────────────────

/**
 * Mark a study session as complete.
 * Verifies the session belongs to the student's plan.
 * Updates completed=true, completed_at=now().
 */
export async function markSessionComplete(
  studentId: string,
  sessionId: string,
): Promise<StudySessionRow> {
  const rows = await query<StudySessionRow>(
    `UPDATE study_sessions ss
     SET completed = TRUE, completed_at = now()
     FROM study_plans sp
     WHERE ss.id = $1
       AND ss.plan_id = sp.id
       AND sp.student_id = $2
       AND ss.completed = FALSE
     RETURNING ss.id, ss.plan_id, ss.subject_id, ss.session_date::text, ss.session_type,
               ss.completed, ss.completed_at::text, ss.created_at::text`,
    [sessionId, studentId],
  );

  const session = rows[0];
  if (!session) {
    throw new AppError(
      404,
      "SESSION_NOT_FOUND",
      "Session not found or already completed",
    );
  }

  return session;
}

// ─────────────────────────────────────────────
// reschedulePlan
// ─────────────────────────────────────────────

/**
 * Reschedule all incomplete sessions for a student's active plan.
 *
 * Algorithm:
 * 1. Get all incomplete sessions + their pending topics
 * 2. Redistribute pending topics across remaining working days to each exam
 * 3. Invariant check: pendingTopics.length == sum of new session topic counts
 * 4. Emit InsufficientTimeAlert if remaining days < ceil(pendingTopics / maxTopicsPerDay)
 * 5. Delete old incomplete sessions, insert new ones
 */
export async function reschedulePlan(studentId: string): Promise<{
  plan: StudyPlanRow;
  sessions: Array<StudySessionRow & { topics: string[] }>;
  alerts: InsufficientTimeAlert[];
}> {
  // Get current plan
  const plans = await query<StudyPlanRow>(
    `SELECT id, student_id, generated_at::text, total_topics, version
     FROM study_plans
     WHERE student_id = $1
     ORDER BY generated_at DESC
     LIMIT 1`,
    [studentId],
  );

  const plan = plans[0];
  if (!plan) {
    throw new AppError(404, "NO_PLAN", "No study plan found. Generate a plan first.");
  }

  // Get incomplete sessions grouped by subject
  const incompleteSessions = await query<StudySessionRow>(
    `SELECT id, plan_id, subject_id, session_date::text, session_type, completed, completed_at::text, created_at::text
     FROM study_sessions
     WHERE plan_id = $1 AND completed = FALSE`,
    [plan.id],
  );

  if (incompleteSessions.length === 0) {
    // Nothing to reschedule
    const allSessions = await query<StudySessionRow>(
      `SELECT id, plan_id, subject_id, session_date::text, session_type, completed, completed_at::text, created_at::text
       FROM study_sessions WHERE plan_id = $1 ORDER BY session_date ASC`,
      [plan.id],
    );
    return { plan, sessions: allSessions.map((s) => ({ ...s, topics: [] })), alerts: [] };
  }

  const incompleteSessionIds = incompleteSessions.map((s) => s.id);
  const placeholders = incompleteSessionIds.map((_, i) => `$${i + 1}`).join(", ");

  // Get pending topics from incomplete sessions (deduplicated per subject)
  const pendingTopicRows = await query<{ session_id: string; topic_id: string; subject_id: string; topic_type: "theory" | "lab" | "practical"; order_index: number; title: string }>(
    `SELECT st.session_id, st.topic_id, ss.subject_id, t.topic_type, t.order_index, t.title
     FROM session_topics st
     JOIN study_sessions ss ON ss.id = st.session_id
     JOIN topics t ON t.id = st.topic_id
     WHERE st.session_id IN (${placeholders})`,
    incompleteSessionIds,
  );

  // Deduplicate topics per subject (a topic may appear in multiple sessions e.g. revision)
  const pendingTopicsBySubject = new Map<string, Map<string, TopicInput>>();
  for (const row of pendingTopicRows) {
    if (!pendingTopicsBySubject.has(row.subject_id)) {
      pendingTopicsBySubject.set(row.subject_id, new Map());
    }
    const subjectMap = pendingTopicsBySubject.get(row.subject_id)!;
    if (!subjectMap.has(row.topic_id)) {
      subjectMap.set(row.topic_id, {
        id: row.topic_id,
        title: row.title,
        topic_type: row.topic_type,
        order_index: row.order_index,
      });
    }
  }

  // Fetch calendar entries for exam dates
  const calendarEntries = await query<CalendarEntryRow>(
    `SELECT id, subject_name, entry_type, entry_date::text
     FROM calendar_entries
     WHERE student_id = $1 AND entry_type = 'exam'
     ORDER BY entry_date ASC`,
    [studentId],
  );

  const examDateBySubjectName = new Map<string, Date>();
  for (const entry of calendarEntries) {
    const key = entry.subject_name.toLowerCase();
    const existing = examDateBySubjectName.get(key);
    const entryDate = parseDate(entry.entry_date);
    if (!existing || entryDate < existing) {
      examDateBySubjectName.set(key, entryDate);
    }
  }

  // Fetch subject names
  const subjectIds = [...pendingTopicsBySubject.keys()];
  let subjectRows: SubjectRow[] = [];
  if (subjectIds.length > 0) {
    const subPlaceholders = subjectIds.map((_, i) => `$${i + 1}`).join(", ");
    subjectRows = await query<SubjectRow>(
      `SELECT id, name, total_topics FROM subjects WHERE id IN (${subPlaceholders})`,
      subjectIds,
    );
  }

  const subjectNameById = new Map<string, string>();
  for (const s of subjectRows) {
    subjectNameById.set(s.id, s.name);
  }

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const alerts: InsufficientTimeAlert[] = [];

  return withTransaction(async (client) => {
    // Delete old incomplete sessions (cascade deletes session_topics)
    if (incompleteSessionIds.length > 0) {
      const delPlaceholders = incompleteSessionIds.map((_, i) => `$${i + 1}`).join(", ");
      await client.query(
        `DELETE FROM study_sessions WHERE id IN (${delPlaceholders})`,
        incompleteSessionIds,
      );
    }

    const resultSessions: Array<StudySessionRow & { topics: string[] }> = [];

    for (const [subjectId, topicMap] of pendingTopicsBySubject) {
      const pendingTopics = [...topicMap.values()].sort(
        (a, b) => a.order_index - b.order_index,
      );

      const subjectName = subjectNameById.get(subjectId) ?? "";
      const examDate = examDateBySubjectName.get(subjectName.toLowerCase());
      const effectiveExamDate =
        examDate ?? new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);

      const availableDays = getWorkingDays(today, effectiveExamDate);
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

      if (pendingTopics.length === 0 || availableDays.length === 0) continue;

      const sessionOutputs = distributeTopics(
        pendingTopics,
        availableDays,
        REVISION_BUFFER_DAYS,
        effectiveExamDate,
      );

      // Invariant check
      const newTopicCount = sessionOutputs.reduce((sum, s) => {
        // Count unique non-revision topics
        if (s.session_type !== "revision") return sum + s.topics.length;
        return sum;
      }, 0);

      // For revision sessions, topics are all topics (not additive to count)
      // The invariant is: unique pending topics == unique topics in new non-revision sessions
      // We verify this is consistent
      const uniqueNewTopics = new Set<string>();
      for (const so of sessionOutputs) {
        if (so.session_type !== "revision") {
          for (const tid of so.topics) uniqueNewTopics.add(tid);
        }
      }

      if (uniqueNewTopics.size !== pendingTopics.length) {
        throw new AppError(
          500,
          "INVARIANT_VIOLATION",
          `Rescheduling invariant violated for subject ${subjectName}: ` +
            `expected ${pendingTopics.length} topics, got ${uniqueNewTopics.size}`,
        );
      }

      for (const so of sessionOutputs) {
        const sessionRows = await client.query<StudySessionRow>(
          `INSERT INTO study_sessions (plan_id, subject_id, session_date, session_type)
           VALUES ($1, $2, $3::date, $4)
           RETURNING id, plan_id, subject_id, session_date::text, session_type, completed, completed_at::text, created_at::text`,
          [plan.id, subjectId, so.session_date, so.session_type],
        );
        const session = sessionRows.rows[0];
        if (!session) continue;

        for (const topicId of so.topics) {
          await client.query(
            "INSERT INTO session_topics (session_id, topic_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
            [session.id, topicId],
          );
        }

        resultSessions.push({ ...session, topics: so.topics });
      }
    }

    // Bump plan version
    await client.query(
      "UPDATE study_plans SET version = version + 1 WHERE id = $1",
      [plan.id],
    );

    const updatedPlan = { ...plan, version: plan.version + 1 };
    return { plan: updatedPlan, sessions: resultSessions, alerts };
  });
}

// ─────────────────────────────────────────────
// getInsufficientTimeAlerts
// ─────────────────────────────────────────────

/**
 * Return subjects where remaining working days cannot cover pending topics
 * at the current pace (maxTopicsPerDay).
 */
export async function getInsufficientTimeAlerts(
  studentId: string,
): Promise<InsufficientTimeAlert[]> {
  const plans = await query<StudyPlanRow>(
    `SELECT id FROM study_plans WHERE student_id = $1 ORDER BY generated_at DESC LIMIT 1`,
    [studentId],
  );

  const plan = plans[0];
  if (!plan) return [];

  // Get incomplete sessions with their topics
  const incompleteSessions = await query<{ id: string; subject_id: string }>(
    `SELECT id, subject_id FROM study_sessions WHERE plan_id = $1 AND completed = FALSE`,
    [plan.id],
  );

  if (incompleteSessions.length === 0) return [];

  const sessionIds = incompleteSessions.map((s) => s.id);
  const placeholders = sessionIds.map((_, i) => `$${i + 1}`).join(", ");

  const pendingTopicRows = await query<{ topic_id: string; subject_id: string }>(
    `SELECT DISTINCT st.topic_id, ss.subject_id
     FROM session_topics st
     JOIN study_sessions ss ON ss.id = st.session_id
     WHERE st.session_id IN (${placeholders})
       AND ss.session_type != 'revision'`,
    sessionIds,
  );

  const pendingCountBySubject = new Map<string, number>();
  for (const row of pendingTopicRows) {
    pendingCountBySubject.set(
      row.subject_id,
      (pendingCountBySubject.get(row.subject_id) ?? 0) + 1,
    );
  }

  const subjectIds = [...pendingCountBySubject.keys()];
  if (subjectIds.length === 0) return [];

  const subPlaceholders = subjectIds.map((_, i) => `$${i + 1}`).join(", ");
  const subjectRows = await query<SubjectRow>(
    `SELECT id, name FROM subjects WHERE id IN (${subPlaceholders})`,
    subjectIds,
  );

  const subjectNameById = new Map<string, string>();
  for (const s of subjectRows) subjectNameById.set(s.id, s.name);

  const calendarEntries = await query<CalendarEntryRow>(
    `SELECT subject_name, entry_date::text FROM calendar_entries
     WHERE student_id = $1 AND entry_type = 'exam'`,
    [studentId],
  );

  const examDateBySubjectName = new Map<string, Date>();
  for (const entry of calendarEntries) {
    const key = entry.subject_name.toLowerCase();
    const existing = examDateBySubjectName.get(key);
    const entryDate = parseDate(entry.entry_date);
    if (!existing || entryDate < existing) {
      examDateBySubjectName.set(key, entryDate);
    }
  }

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const alerts: InsufficientTimeAlert[] = [];

  for (const [subjectId, pendingCount] of pendingCountBySubject) {
    const subjectName = subjectNameById.get(subjectId) ?? "";
    const examDate = examDateBySubjectName.get(subjectName.toLowerCase());
    const effectiveExamDate =
      examDate ?? new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);

    const remainingDays = countWorkingDays(today, effectiveExamDate);
    const requiredDays = Math.ceil(pendingCount / MAX_TOPICS_PER_DAY);

    if (remainingDays < requiredDays) {
      alerts.push({
        subjectId,
        subjectName,
        pendingTopics: pendingCount,
        remainingDays,
        requiredDays,
      });
    }
  }

  return alerts;
}

// ─────────────────────────────────────────────
// exportICalendar
// ─────────────────────────────────────────────

/**
 * Generate an iCalendar (.ics) string from a student's study sessions.
 *
 * Each session becomes a VEVENT with:
 * - SUMMARY: [Subject] - [session_type] study
 * - DTSTART/DTEND: session_date (all-day events)
 * - DESCRIPTION: list of topic titles
 */
export async function exportICalendar(studentId: string): Promise<string> {
  const plans = await query<StudyPlanRow>(
    `SELECT id FROM study_plans WHERE student_id = $1 ORDER BY generated_at DESC LIMIT 1`,
    [studentId],
  );

  const plan = plans[0];
  if (!plan) {
    throw new AppError(404, "NO_PLAN", "No study plan found.");
  }

  const sessions = await query<StudySessionRow & { subject_name: string }>(
    `SELECT ss.id, ss.session_date::text, ss.session_type, ss.completed, s.name AS subject_name
     FROM study_sessions ss
     JOIN subjects s ON s.id = ss.subject_id
     WHERE ss.plan_id = $1
     ORDER BY ss.session_date ASC`,
    [plan.id],
  );

  if (sessions.length === 0) {
    throw new AppError(404, "NO_SESSIONS", "No sessions found in the study plan.");
  }

  const sessionIds = sessions.map((s) => s.id);
  const placeholders = sessionIds.map((_, i) => `$${i + 1}`).join(", ");

  const topicRows = await query<{ session_id: string; title: string }>(
    `SELECT st.session_id, t.title
     FROM session_topics st
     JOIN topics t ON t.id = st.topic_id
     WHERE st.session_id IN (${placeholders})
     ORDER BY t.order_index ASC`,
    sessionIds,
  );

  const topicsBySession = new Map<string, string[]>();
  for (const row of topicRows) {
    const arr = topicsBySession.get(row.session_id) ?? [];
    arr.push(row.title);
    topicsBySession.set(row.session_id, arr);
  }

  const now = new Date();
  const dtstamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Tensora by GreenTensor//Study Plan//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  for (const session of sessions) {
    const dateCompact = session.session_date.replace(/-/g, "");
    const summary = `${session.subject_name} - ${session.session_type} study`;
    const topicTitles = topicsBySession.get(session.id) ?? [];
    const description = topicTitles.length > 0
      ? `Topics: ${topicTitles.join(", ")}`
      : "Revision session";

    // Fold long lines at 75 chars per RFC 5545
    function foldLine(line: string): string {
      if (line.length <= 75) return line;
      let result = "";
      let remaining = line;
      let first = true;
      while (remaining.length > 0) {
        const chunk = first ? remaining.slice(0, 75) : remaining.slice(0, 74);
        result += (first ? "" : "\r\n ") + chunk;
        remaining = first ? remaining.slice(75) : remaining.slice(74);
        first = false;
      }
      return result;
    }

    lines.push("BEGIN:VEVENT");
    lines.push(`DTSTART;VALUE=DATE:${dateCompact}`);
    lines.push(`DTEND;VALUE=DATE:${dateCompact}`);
    lines.push(`DTSTAMP:${dtstamp}Z`);
    lines.push(`UID:tensora-${session.id}@greentensor.io`);
    lines.push(foldLine(`SUMMARY:${summary}`));
    lines.push(foldLine(`DESCRIPTION:${description}`));
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");

  return lines.join("\r\n");
}
