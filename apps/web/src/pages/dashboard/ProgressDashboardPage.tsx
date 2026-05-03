/**
 * ProgressDashboardPage — semester progress overview.
 *
 * Route: /progress
 *
 * - Subject cards: coverage % (progress bar, green), avg confidence score
 * - Weak topics section: red-bordered list of topics with score < 60
 * - Semester timeline: horizontal scrollable row of date markers
 * - "Exam in 7 days" warning: highlight weak topics for upcoming exams
 * - Uses color tokens, loading skeleton, error states
 */

import { useState, useEffect, useCallback } from "react";
import { colors } from "../../styles/tokens.js";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

interface SubjectProgress {
  subjectId: string;
  subjectName: string;
  totalTopics: number;
  coveredTopics: number;
  avgConfidence: number;
}

interface WeakTopic {
  topicId: string;
  topicTitle: string;
  subjectId: string;
  subjectName: string;
  score: number;
}

interface TimelineEntry {
  type: "study_session" | "exam" | "deadline" | "lab";
  date: string;
  title: string;
  subjectName: string;
  completed?: boolean;
}

// ─────────────────────────────────────────────
// API helpers
// ─────────────────────────────────────────────

const API_BASE = "/api/v1";

function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem("accessToken");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: getAuthHeaders() });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(body.error?.message ?? `Request failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

// ─────────────────────────────────────────────
// Skeleton loader
// ─────────────────────────────────────────────

function Skeleton({ height = 80, count = 3 }: { height?: number; count?: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          style={{
            height,
            borderRadius: 8,
            background: `linear-gradient(90deg, ${colors.gray100} 25%, #e8e8e8 50%, ${colors.gray100} 75%)`,
            backgroundSize: "200% 100%",
            animation: "shimmer 1.5s infinite",
          }}
        />
      ))}
      <style>{`
        @keyframes shimmer {
          0% { background-position: 200% 0; }
          100% { background-position: -200% 0; }
        }
      `}</style>
    </div>
  );
}

// ─────────────────────────────────────────────
// Error banner
// ─────────────────────────────────────────────

function ErrorBanner({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      style={{
        padding: "14px 18px",
        borderRadius: 8,
        background: "#FFEBEE",
        border: "1px solid #EF9A9A",
        color: "#C62828",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        marginBottom: 20,
      }}
    >
      <span>{message}</span>
      <button
        onClick={onRetry}
        style={{
          padding: "6px 14px",
          borderRadius: 6,
          border: "1px solid #C62828",
          background: "transparent",
          color: "#C62828",
          cursor: "pointer",
          fontSize: 13,
          fontWeight: 600,
        }}
      >
        Retry
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────
// Progress bar
// ─────────────────────────────────────────────

function ProgressBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div
      style={{
        height: 8,
        borderRadius: 4,
        background: colors.gray100,
        overflow: "hidden",
      }}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={`${Math.round(pct)}% coverage`}
    >
      <div
        style={{
          height: "100%",
          width: `${pct}%`,
          background: pct >= 60 ? colors.green500 : colors.blue400,
          borderRadius: 4,
          transition: "width 0.4s ease",
        }}
      />
    </div>
  );
}

// ─────────────────────────────────────────────
// Subject card
// ─────────────────────────────────────────────

function SubjectCard({ subject }: { subject: SubjectProgress }) {
  const coveragePct =
    subject.totalTopics > 0
      ? Math.round((subject.coveredTopics / subject.totalTopics) * 100)
      : 0;
  const confidenceColor =
    subject.avgConfidence >= 60 ? colors.green700 : "#C62828";

  return (
    <div
      style={{
        border: `1px solid ${colors.green100}`,
        borderRadius: 12,
        padding: "20px 22px",
        background: colors.white,
        boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          marginBottom: 14,
          gap: 12,
        }}
      >
        <h3
          style={{
            margin: 0,
            fontSize: 16,
            fontWeight: 700,
            color: colors.green900,
          }}
        >
          {subject.subjectName}
        </h3>
        <div
          style={{
            fontSize: 22,
            fontWeight: 800,
            color: confidenceColor,
            flexShrink: 0,
          }}
          aria-label={`Average confidence: ${Math.round(subject.avgConfidence)}%`}
        >
          {Math.round(subject.avgConfidence)}%
        </div>
      </div>

      <div style={{ marginBottom: 8 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 12,
            color: colors.gray700,
            marginBottom: 4,
          }}
        >
          <span>Coverage</span>
          <span>
            {subject.coveredTopics}/{subject.totalTopics} topics ({coveragePct}%)
          </span>
        </div>
        <ProgressBar value={subject.coveredTopics} max={subject.totalTopics} />
      </div>

      <div
        style={{
          fontSize: 12,
          color: colors.gray700,
          marginTop: 10,
        }}
      >
        Avg confidence:{" "}
        <span style={{ fontWeight: 600, color: confidenceColor }}>
          {Math.round(subject.avgConfidence)}%
        </span>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Weak topic item
// ─────────────────────────────────────────────

function WeakTopicItem({ topic }: { topic: WeakTopic }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "10px 14px",
        borderRadius: 8,
        border: "1px solid #EF9A9A",
        background: "#FFF8F8",
        gap: 12,
      }}
    >
      <div>
        <div style={{ fontSize: 14, fontWeight: 600, color: "#B71C1C" }}>
          {topic.topicTitle}
        </div>
        <div style={{ fontSize: 12, color: colors.gray700, marginTop: 2 }}>
          {topic.subjectName}
        </div>
      </div>
      <div
        style={{
          fontSize: 18,
          fontWeight: 800,
          color: "#C62828",
          flexShrink: 0,
        }}
        aria-label={`Confidence score: ${topic.score}%`}
      >
        {topic.score}%
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Timeline entry
// ─────────────────────────────────────────────

const TIMELINE_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  exam: { bg: "#FFEBEE", text: "#C62828", border: "#EF9A9A" },
  deadline: { bg: "#FFF3E0", text: "#E65100", border: "#FFCC80" },
  lab: { bg: "#E3F2FD", text: colors.blue700, border: colors.blue400 },
  study_session: { bg: colors.green100, text: colors.green900, border: colors.green500 },
};

function TimelineItem({ entry }: { entry: TimelineEntry }) {
  const style = TIMELINE_COLORS[entry.type] ?? TIMELINE_COLORS["study_session"]!;
  const date = new Date(entry.date + "T00:00:00");
  const dayStr = date.toLocaleDateString("en-US", { month: "short", day: "numeric" });

  return (
    <div
      style={{
        flexShrink: 0,
        width: 120,
        padding: "12px 10px",
        borderRadius: 10,
        border: `1.5px solid ${style.border}`,
        background: style.bg,
        textAlign: "center",
        opacity: entry.completed ? 0.6 : 1,
      }}
    >
      <div
        style={{
          fontSize: 12,
          fontWeight: 700,
          color: style.text,
          marginBottom: 4,
        }}
      >
        {dayStr}
      </div>
      <div
        style={{
          fontSize: 11,
          fontWeight: 600,
          color: style.text,
          textTransform: "capitalize",
          marginBottom: 4,
        }}
      >
        {entry.type.replace("_", " ")}
      </div>
      <div
        style={{
          fontSize: 10,
          color: style.text,
          opacity: 0.8,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
        title={entry.subjectName}
      >
        {entry.subjectName}
      </div>
      {entry.completed && (
        <div style={{ fontSize: 10, color: colors.green700, marginTop: 4, fontWeight: 700 }}>
          ✓ Done
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
// Exam proximity warning
// ─────────────────────────────────────────────

function ExamWarning({
  timeline,
  weakTopics,
}: {
  timeline: TimelineEntry[];
  weakTopics: WeakTopic[];
}) {
  const now = new Date();
  const sevenDaysFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const upcomingExams = timeline.filter((e) => {
    if (e.type !== "exam") return false;
    const examDate = new Date(e.date + "T00:00:00");
    return examDate >= now && examDate <= sevenDaysFromNow;
  });

  if (upcomingExams.length === 0 || weakTopics.length === 0) return null;

  const examSubjectNames = new Set(upcomingExams.map((e) => e.subjectName.toLowerCase()));
  const relevantWeakTopics = weakTopics.filter((t) =>
    examSubjectNames.has(t.subjectName.toLowerCase()),
  );

  if (relevantWeakTopics.length === 0) return null;

  return (
    <div
      style={{
        padding: "16px 20px",
        borderRadius: 10,
        background: "#FFF3E0",
        border: "1.5px solid #FFCC80",
        marginBottom: 28,
      }}
      role="alert"
    >
      <div
        style={{
          fontSize: 15,
          fontWeight: 700,
          color: "#E65100",
          marginBottom: 8,
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <span>⚠️</span>
        <span>Exam in 7 days — Weak Topics to Review</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {relevantWeakTopics.map((t) => (
          <div
            key={t.topicId}
            style={{
              fontSize: 13,
              color: "#BF360C",
              display: "flex",
              justifyContent: "space-between",
            }}
          >
            <span>
              {t.topicTitle} <span style={{ opacity: 0.7 }}>({t.subjectName})</span>
            </span>
            <span style={{ fontWeight: 700 }}>{t.score}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// ProgressDashboardPage
// ─────────────────────────────────────────────

export function ProgressDashboardPage() {
  const [subjects, setSubjects] = useState<SubjectProgress[]>([]);
  const [weakTopics, setWeakTopics] = useState<WeakTopic[]>([]);
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryData, weakData, timelineData] = await Promise.all([
        fetchJson<{ subjects: SubjectProgress[] }>(`${API_BASE}/progress/summary`),
        fetchJson<{ weakTopics: WeakTopic[] }>(`${API_BASE}/tests/weak-topics`),
        fetchJson<{ timeline: TimelineEntry[] }>(`${API_BASE}/progress/timeline`),
      ]);
      setSubjects(summaryData.subjects ?? []);
      setWeakTopics(weakData.weakTopics ?? []);
      setTimeline(timelineData.timeline ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load progress data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div
      style={{
        minHeight: "100vh",
        background: colors.gray100,
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Header */}
      <div
        style={{
          background: colors.green700,
          color: colors.white,
          padding: "20px 32px",
        }}
      >
        <div style={{ fontSize: 12, opacity: 0.8, marginBottom: 4 }}>
          Tensora by GreenTensor
        </div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Progress Dashboard</h1>
        <p style={{ margin: "4px 0 0", fontSize: 13, opacity: 0.85 }}>
          Track your semester progress and confidence scores
        </p>
      </div>

      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "28px 24px" }}>
        {error && <ErrorBanner message={error} onRetry={loadData} />}

        {/* Exam proximity warning */}
        {!loading && (
          <ExamWarning timeline={timeline} weakTopics={weakTopics} />
        )}

        {/* Subject cards */}
        <section style={{ marginBottom: 36 }}>
          <h2
            style={{
              fontSize: 17,
              fontWeight: 700,
              color: colors.green900,
              marginBottom: 16,
              marginTop: 0,
            }}
          >
            Subjects
          </h2>
          {loading ? (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                gap: 16,
              }}
            >
              <Skeleton count={3} height={120} />
            </div>
          ) : subjects.length === 0 ? (
            <p style={{ color: colors.gray700 }}>
              No subjects found. Upload study materials to get started.
            </p>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                gap: 16,
              }}
            >
              {subjects.map((s) => (
                <SubjectCard key={s.subjectId} subject={s} />
              ))}
            </div>
          )}
        </section>

        {/* Weak topics */}
        <section style={{ marginBottom: 36 }}>
          <h2
            style={{
              fontSize: 17,
              fontWeight: 700,
              color: colors.green900,
              marginBottom: 16,
              marginTop: 0,
            }}
          >
            Weak Topics{" "}
            {weakTopics.length > 0 && (
              <span
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  color: "#C62828",
                  background: "#FFEBEE",
                  padding: "2px 8px",
                  borderRadius: 10,
                  marginLeft: 8,
                }}
              >
                {weakTopics.length}
              </span>
            )}
          </h2>
          {loading ? (
            <Skeleton count={4} height={60} />
          ) : weakTopics.length === 0 ? (
            <div
              style={{
                padding: "16px 20px",
                borderRadius: 8,
                background: "#E8F5E9",
                border: `1px solid ${colors.green500}`,
                color: colors.green900,
                fontSize: 14,
              }}
            >
              No weak topics! All your confidence scores are above 60%.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {weakTopics.map((t) => (
                <WeakTopicItem key={t.topicId} topic={t} />
              ))}
            </div>
          )}
        </section>

        {/* Semester timeline */}
        <section>
          <h2
            style={{
              fontSize: 17,
              fontWeight: 700,
              color: colors.green900,
              marginBottom: 16,
              marginTop: 0,
            }}
          >
            Semester Timeline
          </h2>
          {loading ? (
            <div style={{ height: 100, borderRadius: 8, background: colors.gray100 }} />
          ) : timeline.length === 0 ? (
            <p style={{ color: colors.gray700 }}>
              No timeline entries yet. Generate a study plan to see your schedule.
            </p>
          ) : (
            <div
              style={{
                overflowX: "auto",
                paddingBottom: 12,
              }}
              role="region"
              aria-label="Semester timeline"
            >
              <div
                style={{
                  display: "flex",
                  gap: 12,
                  minWidth: "max-content",
                  padding: "4px 2px",
                }}
              >
                {timeline.map((entry, i) => (
                  <TimelineItem key={`${entry.type}-${entry.date}-${i}`} entry={entry} />
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default ProgressDashboardPage;
