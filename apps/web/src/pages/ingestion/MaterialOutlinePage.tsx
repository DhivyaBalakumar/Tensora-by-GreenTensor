/**
 * MaterialOutlinePage — display subject knowledge base as a collapsible topic tree.
 *
 * Shows subject name, topic list with type badges and order indices.
 * Includes loading skeleton and error state.
 */

import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { colors } from "../../styles/tokens.js";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

type TopicType = "theory" | "lab" | "practical";

interface TopicOutlineItem {
  id: string;
  title: string;
  topicType: TopicType;
  orderIndex: number;
}

interface OutlineResponse {
  subjectId: string;
  outline: TopicOutlineItem[];
}

// ─────────────────────────────────────────────
// Topic type badge
// ─────────────────────────────────────────────

function TopicTypeBadge({ type }: { type: TopicType }) {
  const styles: Record<TopicType, React.CSSProperties> = {
    theory: {
      background: colors.green100,
      color: colors.green700,
      border: `1px solid ${colors.green500}`,
    },
    lab: {
      background: "#E3F2FD",
      color: colors.blue700,
      border: `1px solid ${colors.blue400}`,
    },
    practical: {
      background: colors.gray100,
      color: colors.gray700,
      border: "1px solid #BDBDBD",
    },
  };

  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        borderRadius: 10,
        fontSize: 11,
        fontWeight: 600,
        textTransform: "uppercase",
        letterSpacing: "0.04em",
        ...styles[type],
      }}
    >
      {type}
    </span>
  );
}

// ─────────────────────────────────────────────
// Skeleton loader
// ─────────────────────────────────────────────

function SkeletonRow() {
  return (
    <div
      aria-hidden="true"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "12px 16px",
        borderBottom: `1px solid ${colors.gray100}`,
      }}
    >
      <div
        style={{
          width: 24,
          height: 14,
          borderRadius: 4,
          background: "#E0E0E0",
          animation: "pulse 1.4s ease-in-out infinite",
        }}
      />
      <div
        style={{
          flex: 1,
          height: 14,
          borderRadius: 4,
          background: "#E0E0E0",
          animation: "pulse 1.4s ease-in-out infinite",
        }}
      />
      <div
        style={{
          width: 60,
          height: 20,
          borderRadius: 10,
          background: "#E0E0E0",
          animation: "pulse 1.4s ease-in-out infinite",
        }}
      />
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading subject outline"
      style={{
        background: colors.white,
        borderRadius: 8,
        boxShadow: "0 1px 4px rgba(0,0,0,0.08)",
        overflow: "hidden",
      }}
    >
      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
      `}</style>
      {Array.from({ length: 6 }).map((_, i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────
// Topic row
// ─────────────────────────────────────────────

function TopicRow({ topic }: { topic: TopicOutlineItem }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "12px 16px",
        borderBottom: `1px solid ${colors.gray100}`,
        transition: "background 0.1s",
      }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLDivElement).style.background = colors.gray100;
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLDivElement).style.background = "transparent";
      }}
    >
      {/* Order index */}
      <span
        style={{
          minWidth: 28,
          height: 28,
          borderRadius: "50%",
          background: colors.green100,
          color: colors.green700,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 12,
          fontWeight: 700,
          flexShrink: 0,
        }}
        aria-label={`Topic ${topic.orderIndex + 1}`}
      >
        {topic.orderIndex + 1}
      </span>

      {/* Title */}
      <span
        style={{
          flex: 1,
          fontSize: 14,
          color: colors.gray700,
          fontWeight: 500,
        }}
      >
        {topic.title}
      </span>

      {/* Type badge */}
      <TopicTypeBadge type={topic.topicType} />
    </div>
  );
}

// ─────────────────────────────────────────────
// Collapsible subject section
// ─────────────────────────────────────────────

function SubjectSection({
  subjectId,
  topics,
}: {
  subjectId: string;
  topics: TopicOutlineItem[];
}) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div
      style={{
        background: colors.white,
        borderRadius: 8,
        boxShadow: "0 1px 4px rgba(0,0,0,0.08)",
        overflow: "hidden",
      }}
    >
      {/* Header */}
      <button
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        aria-controls={`topics-${subjectId}`}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "16px 20px",
          background: colors.green700,
          border: "none",
          cursor: "pointer",
          fontFamily: "inherit",
          color: colors.white,
        }}
      >
        <span style={{ fontSize: 16, fontWeight: 700 }}>
          Subject Knowledge Base
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span
            style={{
              background: "rgba(255,255,255,0.2)",
              borderRadius: 12,
              padding: "2px 10px",
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            {topics.length} topic{topics.length !== 1 ? "s" : ""}
          </span>
          <span
            style={{
              fontSize: 18,
              transform: collapsed ? "rotate(-90deg)" : "rotate(0deg)",
              transition: "transform 0.2s",
              display: "inline-block",
            }}
            aria-hidden="true"
          >
            ▾
          </span>
        </span>
      </button>

      {/* Topics list */}
      {!collapsed && (
        <div id={`topics-${subjectId}`}>
          {topics.length === 0 ? (
            <div
              style={{
                padding: "24px 20px",
                color: colors.gray700,
                fontSize: 14,
                textAlign: "center",
              }}
            >
              No topics found for this subject.
            </div>
          ) : (
            topics.map((topic) => <TopicRow key={topic.id} topic={topic} />)
          )}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
// Main page
// ─────────────────────────────────────────────

export function MaterialOutlinePage() {
  const { subjectId } = useParams<{ subjectId: string }>();

  const [data, setData] = useState<OutlineResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!subjectId) {
      setError("No subject ID provided.");
      setLoading(false);
      return;
    }

    let cancelled = false;

    async function fetchOutline() {
      try {
        const res = await fetch(`/api/v1/ingestion/materials/${subjectId}`, {
          credentials: "include",
        });

        if (!res.ok) {
          const body = (await res.json()) as { error?: { message?: string } };
          throw new Error(body.error?.message ?? `Server error ${res.status}`);
        }

        const json = (await res.json()) as OutlineResponse;
        if (!cancelled) {
          setData(json);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load subject outline. Please try again.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void fetchOutline();
    return () => {
      cancelled = true;
    };
  }, [subjectId]);

  // ─── Styles ───────────────────────────────

  const pageStyle: React.CSSProperties = {
    minHeight: "100vh",
    background: colors.white,
    fontFamily: "system-ui, sans-serif",
    padding: "32px 24px",
    maxWidth: 800,
    margin: "0 auto",
  };

  const headingStyle: React.CSSProperties = {
    fontSize: 24,
    fontWeight: 700,
    color: colors.green700,
    marginBottom: 4,
  };

  const subheadingStyle: React.CSSProperties = {
    fontSize: 14,
    color: colors.gray700,
    marginBottom: 24,
  };

  return (
    <div style={pageStyle}>
      <h1 style={headingStyle}>Subject Knowledge Base</h1>
      <p style={subheadingStyle}>
        Topics extracted from your uploaded study materials.
      </p>

      {/* Error state */}
      {error && (
        <div
          role="alert"
          style={{
            background: "#FFEBEE",
            border: "1px solid #EF9A9A",
            borderRadius: 6,
            padding: "16px 20px",
            color: "#C62828",
            fontSize: 14,
          }}
        >
          <strong>Could not load outline:</strong> {error}
        </div>
      )}

      {/* Loading skeleton */}
      {loading && !error && <LoadingSkeleton />}

      {/* Content */}
      {!loading && !error && data && (
        <SubjectSection subjectId={data.subjectId} topics={data.outline} />
      )}
    </div>
  );
}
