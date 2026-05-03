/**
 * Progress Service — progress summary, topic confidences, and semester timeline.
 */

import { query } from "../lib/database.js";
import { AppError } from "../middleware/errorHandler.js";

// ─────────────────────────────────────────────
// getProgressSummary
// ─────────────────────────────────────────────

export interface SubjectProgress {
  subjectId: string;
  subjectName: string;
  totalTopics: number;
  coveredTopics: number;
  avgConfidence: number;
}

export async function getProgressSummary(
  studentId: string,
): Promise<{ subjects: SubjectProgress[] }> {
  const rows = await query<{
    id: string;
    name: string;
    total_topics: number;
    covered_topics: string;
    avg_confidence: string;
  }>(
    `SELECT s.id, s.name, s.total_topics,
       COUNT(DISTINCT cs.topic_id) FILTER (WHERE cs.score > 0) AS covered_topics,
       COALESCE(AVG(cs.score), 0) AS avg_confidence
     FROM subjects s
     LEFT JOIN topics t ON t.subject_id = s.id
     LEFT JOIN confidence_scores cs ON cs.topic_id = t.id AND cs.student_id = $1
     WHERE s.student_id = $1
     GROUP BY s.id, s.name, s.total_topics
     ORDER BY s.name ASC`,
    [studentId],
  );

  return {
    subjects: rows.map((r) => ({
      subjectId: r.id,
      subjectName: r.name,
      totalTopics: r.total_topics,
      coveredTopics: parseInt(r.covered_topics, 10) || 0,
      avgConfidence: Math.round(parseFloat(r.avg_confidence) * 100) / 100,
    })),
  };
}

// ─────────────────────────────────────────────
// getTopicConfidences
// ─────────────────────────────────────────────

export interface TopicConfidence {
  topicId: string;
  topicTitle: string;
  score: number;
  isWeak: boolean;
  orderIndex: number;
}

export async function getTopicConfidences(
  studentId: string,
  subjectId: string,
): Promise<{ topics: TopicConfidence[] }> {
  // Verify subject ownership
  const subjects = await query<{ id: string }>(
    "SELECT id FROM subjects WHERE id = $1 AND student_id = $2",
    [subjectId, studentId],
  );
  if (subjects.length === 0) {
    throw new AppError(404, "SUBJECT_NOT_FOUND", "Subject not found");
  }

  const rows = await query<{
    topic_id: string;
    topic_title: string;
    score: number | null;
    order_index: number;
  }>(
    `SELECT t.id AS topic_id, t.title AS topic_title, cs.score, t.order_index
     FROM topics t
     LEFT JOIN confidence_scores cs ON cs.topic_id = t.id AND cs.student_id = $1
     WHERE t.subject_id = $2
     ORDER BY t.order_index ASC`,
    [studentId, subjectId],
  );

  return {
    topics: rows.map((r) => ({
      topicId: r.topic_id,
      topicTitle: r.topic_title,
      score: r.score ?? 0,
      isWeak: (r.score ?? 0) < 60,
      orderIndex: r.order_index,
    })),
  };
}

// ─────────────────────────────────────────────
// getSemesterTimeline
// ─────────────────────────────────────────────

export interface TimelineEntry {
  type: "study_session" | "exam" | "deadline" | "lab";
  date: string;
  title: string;
  subjectName: string;
  completed?: boolean;
}

export async function getSemesterTimeline(
  studentId: string,
): Promise<{ timeline: TimelineEntry[] }> {
  // Fetch study sessions with subject name
  const sessionRows = await query<{
    session_date: string;
    session_type: string;
    completed: boolean;
    subject_name: string;
  }>(
    `SELECT ss.session_date::text, ss.session_type, ss.completed, s.name AS subject_name
     FROM study_sessions ss
     JOIN study_plans sp ON sp.id = ss.plan_id
     JOIN subjects s ON s.id = ss.subject_id
     WHERE sp.student_id = $1
     ORDER BY ss.session_date ASC`,
    [studentId],
  );

  // Fetch calendar entries (exam dates, deadlines, labs)
  const calendarRows = await query<{
    entry_date: string;
    entry_type: string;
    subject_name: string;
  }>(
    `SELECT entry_date::text, entry_type, subject_name
     FROM calendar_entries
     WHERE student_id = $1
     ORDER BY entry_date ASC`,
    [studentId],
  );

  const timeline: TimelineEntry[] = [];

  for (const row of sessionRows) {
    timeline.push({
      type: "study_session",
      date: row.session_date,
      title: `${row.session_type.charAt(0).toUpperCase() + row.session_type.slice(1)} Study`,
      subjectName: row.subject_name,
      completed: row.completed,
    });
  }

  for (const row of calendarRows) {
    timeline.push({
      type: row.entry_type as "exam" | "deadline" | "lab",
      date: row.entry_date,
      title: row.entry_type.charAt(0).toUpperCase() + row.entry_type.slice(1),
      subjectName: row.subject_name,
    });
  }

  // Sort combined timeline by date
  timeline.sort((a, b) => a.date.localeCompare(b.date));

  return { timeline };
}
