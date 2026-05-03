/**
 * StudyAidsPage — AI-generated study aids for a subject.
 *
 * Tabs: Summary | Flashcards | Concept Map | Viva Bank
 *
 * Route: /subjects/:subjectId/aids
 */

import { useState, useEffect, useCallback } from "react";
import { useParams } from "react-router-dom";
import { colors } from "../../styles/tokens.js";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

interface TopicSummary {
  topicId: string;
  title: string;
  summary: string;
}

interface Flashcard {
  topicId: string;
  front: string;
  back: string;
}

interface ConceptNode {
  id: string;
  label: string;
}

interface ConceptEdge {
  from: string;
  to: string;
  label: string;
}

interface ConceptMap {
  nodes: ConceptNode[];
  edges: ConceptEdge[];
}

interface VivaQuestion {
  topicId: string;
  question: string;
  expectedAnswer: string;
  difficulty: "easy" | "medium" | "hard";
}

type TabId = "summary" | "flashcards" | "conceptmap" | "viva";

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

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errBody.error?.message ?? `Request failed: ${res.status}`);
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
        padding: "16px 20px",
        borderRadius: 8,
        background: "#FFEBEE",
        border: "1px solid #EF9A9A",
        color: "#C62828",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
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
// Generate button
// ─────────────────────────────────────────────

function GenerateButton({
  label,
  onClick,
  loading,
}: {
  label: string;
  onClick: () => void;
  loading: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={loading}
      style={{
        padding: "10px 20px",
        borderRadius: 8,
        border: "none",
        background: loading ? colors.gray100 : colors.green700,
        color: loading ? colors.gray700 : colors.white,
        cursor: loading ? "not-allowed" : "pointer",
        fontSize: 14,
        fontWeight: 600,
        transition: "background 0.2s",
      }}
    >
      {loading ? "Generating…" : label}
    </button>
  );
}

// ─────────────────────────────────────────────
// Summary Tab
// ─────────────────────────────────────────────

function SummaryTab({ subjectId }: { subjectId: string }) {
  const [summaries, setSummaries] = useState<TopicSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchJson<{ summaries: TopicSummary[] }>(
        `${API_BASE}/aids/${subjectId}/summary`,
      );
      setSummaries(data.summaries ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load summaries");
    } finally {
      setLoading(false);
    }
  }, [subjectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const generate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const data = await postJson<{ summary: { summaries: TopicSummary[] } }>(
        `${API_BASE}/aids/generate`,
        { subjectId, aidTypes: ["summary"] },
      );
      setSummaries(data.summary?.summaries ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate summaries");
    } finally {
      setGenerating(false);
    }
  };

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (loading) return <Skeleton count={4} height={72} />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {error && <ErrorBanner message={error} onRetry={load} />}
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <GenerateButton label="Generate Summaries" onClick={generate} loading={generating} />
      </div>
      {summaries.length === 0 && !error && (
        <p style={{ color: colors.gray700, textAlign: "center", padding: "32px 0" }}>
          No summaries yet. Click "Generate Summaries" to create them.
        </p>
      )}
      {summaries.map((s) => (
        <div
          key={s.topicId}
          style={{
            border: `1px solid ${colors.green100}`,
            borderRadius: 8,
            overflow: "hidden",
          }}
        >
          <button
            onClick={() => toggleExpand(s.topicId)}
            style={{
              width: "100%",
              padding: "14px 18px",
              background: expanded.has(s.topicId) ? colors.green100 : colors.white,
              border: "none",
              cursor: "pointer",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              fontSize: 15,
              fontWeight: 600,
              color: colors.green900,
              textAlign: "left",
            }}
            aria-expanded={expanded.has(s.topicId)}
          >
            <span>{s.title}</span>
            <span style={{ fontSize: 18, lineHeight: 1 }}>
              {expanded.has(s.topicId) ? "−" : "+"}
            </span>
          </button>
          {expanded.has(s.topicId) && (
            <div
              style={{
                padding: "14px 18px",
                background: colors.white,
                color: colors.gray700,
                fontSize: 14,
                lineHeight: 1.6,
                borderTop: `1px solid ${colors.green100}`,
              }}
            >
              {s.summary}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────
// Flashcard component
// ─────────────────────────────────────────────

function FlipCard({ card }: { card: Flashcard }) {
  const [flipped, setFlipped] = useState(false);

  return (
    <div
      onClick={() => setFlipped((f) => !f)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && setFlipped((f) => !f)}
      aria-label={flipped ? `Answer: ${card.back}` : `Question: ${card.front}`}
      style={{
        cursor: "pointer",
        borderRadius: 12,
        minHeight: 140,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "20px 24px",
        textAlign: "center",
        fontSize: 15,
        fontWeight: flipped ? 400 : 600,
        background: flipped ? colors.white : colors.green500,
        color: flipped ? colors.gray700 : colors.white,
        border: `2px solid ${flipped ? colors.green100 : colors.green500}`,
        boxShadow: "0 2px 8px rgba(0,0,0,0.08)",
        transition: "background 0.25s, color 0.25s",
        userSelect: "none",
      }}
    >
      <div>
        <div
          style={{
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            marginBottom: 8,
            opacity: 0.7,
          }}
        >
          {flipped ? "Answer" : "Question"}
        </div>
        {flipped ? card.back : card.front}
        <div style={{ fontSize: 11, marginTop: 10, opacity: 0.5 }}>
          Click to {flipped ? "see question" : "reveal answer"}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Flashcards Tab
// ─────────────────────────────────────────────

function FlashcardsTab({ subjectId }: { subjectId: string }) {
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchJson<{ flashcards: Flashcard[] }>(
        `${API_BASE}/aids/${subjectId}/flashcards`,
      );
      setFlashcards(data.flashcards ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load flashcards");
    } finally {
      setLoading(false);
    }
  }, [subjectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const generate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const data = await postJson<{ flashcards: { flashcards: Flashcard[] } }>(
        `${API_BASE}/aids/generate`,
        { subjectId, aidTypes: ["flashcards"] },
      );
      setFlashcards(data.flashcards?.flashcards ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate flashcards");
    } finally {
      setGenerating(false);
    }
  };

  if (loading) return <Skeleton count={4} height={140} />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {error && <ErrorBanner message={error} onRetry={load} />}
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <GenerateButton label="Generate Flashcards" onClick={generate} loading={generating} />
      </div>
      {flashcards.length === 0 && !error && (
        <p style={{ color: colors.gray700, textAlign: "center", padding: "32px 0" }}>
          No flashcards yet. Click "Generate Flashcards" to create them.
        </p>
      )}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
          gap: 16,
        }}
      >
        {flashcards.map((card, i) => (
          <FlipCard key={`${card.topicId}-${i}`} card={card} />
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Concept Map Tab
// ─────────────────────────────────────────────

function ConceptMapTab({ subjectId }: { subjectId: string }) {
  const [conceptMap, setConceptMap] = useState<ConceptMap | null>(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchJson<{ conceptMap: ConceptMap }>(
        `${API_BASE}/aids/${subjectId}/conceptmap`,
      );
      setConceptMap(data.conceptMap ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load concept map");
    } finally {
      setLoading(false);
    }
  }, [subjectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const generate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const data = await postJson<{ conceptMap: ConceptMap }>(
        `${API_BASE}/aids/generate`,
        { subjectId, aidTypes: ["concept_map"] },
      );
      setConceptMap(data.conceptMap ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate concept map");
    } finally {
      setGenerating(false);
    }
  };

  if (loading) return <Skeleton count={3} height={60} />;

  const nodeMap = new Map<string, string>(
    (conceptMap?.nodes ?? []).map((n) => [n.id, n.label]),
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {error && <ErrorBanner message={error} onRetry={load} />}
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <GenerateButton label="Generate Concept Map" onClick={generate} loading={generating} />
      </div>
      {(!conceptMap || (conceptMap.nodes.length === 0 && conceptMap.edges.length === 0)) &&
        !error && (
          <p style={{ color: colors.gray700, textAlign: "center", padding: "32px 0" }}>
            No concept map yet. Click "Generate Concept Map" to create one.
          </p>
        )}
      {conceptMap && conceptMap.nodes.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <h3
              style={{
                fontSize: 14,
                fontWeight: 700,
                color: colors.green900,
                marginBottom: 8,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
              }}
            >
              Topics ({conceptMap.nodes.length})
            </h3>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {conceptMap.nodes.map((node) => (
                <span
                  key={node.id}
                  style={{
                    padding: "6px 14px",
                    borderRadius: 20,
                    background: colors.green100,
                    color: colors.green900,
                    fontSize: 13,
                    fontWeight: 500,
                  }}
                >
                  {node.label}
                </span>
              ))}
            </div>
          </div>
          {conceptMap.edges.length > 0 && (
            <div>
              <h3
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  color: colors.green900,
                  marginBottom: 8,
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                }}
              >
                Relationships ({conceptMap.edges.length})
              </h3>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {conceptMap.edges.map((edge, i) => (
                  <div
                    key={i}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      padding: "10px 14px",
                      borderRadius: 8,
                      background: colors.gray100,
                      fontSize: 13,
                    }}
                  >
                    <span
                      style={{
                        fontWeight: 600,
                        color: colors.green700,
                        flexShrink: 0,
                      }}
                    >
                      {nodeMap.get(edge.from) ?? edge.from}
                    </span>
                    <span
                      style={{
                        padding: "2px 10px",
                        borderRadius: 12,
                        background: colors.blue400,
                        color: colors.white,
                        fontSize: 11,
                        fontWeight: 600,
                        flexShrink: 0,
                      }}
                    >
                      {edge.label}
                    </span>
                    <span
                      style={{
                        fontWeight: 600,
                        color: colors.green700,
                        flexShrink: 0,
                      }}
                    >
                      {nodeMap.get(edge.to) ?? edge.to}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
// Viva Bank Tab
// ─────────────────────────────────────────────

const DIFFICULTY_COLORS: Record<string, string> = {
  easy: "#2E7D32",
  medium: "#F57F17",
  hard: "#C62828",
};

function VivaQuestionItem({ question }: { question: VivaQuestion }) {
  const [open, setOpen] = useState(false);

  return (
    <div
      style={{
        border: `1px solid ${colors.gray100}`,
        borderRadius: 8,
        overflow: "hidden",
      }}
    >
      <button
        onClick={() => setOpen((o) => !o)}
        style={{
          width: "100%",
          padding: "14px 18px",
          background: colors.white,
          border: "none",
          cursor: "pointer",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 12,
          textAlign: "left",
        }}
        aria-expanded={open}
      >
        <span style={{ fontSize: 14, color: "#212121", lineHeight: 1.5, flex: 1 }}>
          {question.question}
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <span
            style={{
              padding: "2px 10px",
              borderRadius: 12,
              background: DIFFICULTY_COLORS[question.difficulty] ?? colors.gray700,
              color: colors.white,
              fontSize: 11,
              fontWeight: 700,
              textTransform: "capitalize",
            }}
          >
            {question.difficulty}
          </span>
          <span style={{ fontSize: 16, color: colors.gray700 }}>{open ? "▲" : "▼"}</span>
        </div>
      </button>
      {open && (
        <div
          style={{
            padding: "12px 18px 16px",
            background: colors.gray100,
            borderTop: `1px solid #E0E0E0`,
            fontSize: 13,
            color: colors.gray700,
            lineHeight: 1.6,
          }}
        >
          <strong style={{ color: colors.green900, display: "block", marginBottom: 4 }}>
            Expected Answer:
          </strong>
          {question.expectedAnswer}
        </div>
      )}
    </div>
  );
}

function VivaBankTab({ subjectId }: { subjectId: string }) {
  const [questions, setQuestions] = useState<VivaQuestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchJson<{ questions: VivaQuestion[] }>(
        `${API_BASE}/aids/${subjectId}/viva`,
      );
      setQuestions(data.questions ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load viva questions");
    } finally {
      setLoading(false);
    }
  }, [subjectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const generate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const data = await postJson<{ vivaQuestions: { questions: VivaQuestion[] } }>(
        `${API_BASE}/aids/generate`,
        { subjectId, aidTypes: ["viva_questions"] },
      );
      setQuestions(data.vivaQuestions?.questions ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate viva questions");
    } finally {
      setGenerating(false);
    }
  };

  if (loading) return <Skeleton count={5} height={56} />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {error && <ErrorBanner message={error} onRetry={load} />}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <span style={{ fontSize: 13, color: colors.gray700 }}>
          {questions.length} question{questions.length !== 1 ? "s" : ""}
        </span>
        <GenerateButton label="Generate Viva Questions" onClick={generate} loading={generating} />
      </div>
      {questions.length === 0 && !error && (
        <p style={{ color: colors.gray700, textAlign: "center", padding: "32px 0" }}>
          No viva questions yet. Click "Generate Viva Questions" to create them.
        </p>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {questions.map((q, i) => (
          <VivaQuestionItem key={`${q.topicId}-${i}`} question={q} />
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Tab bar
// ─────────────────────────────────────────────

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "summary", label: "Summary" },
  { id: "flashcards", label: "Flashcards" },
  { id: "conceptmap", label: "Concept Map" },
  { id: "viva", label: "Viva Bank" },
];

// ─────────────────────────────────────────────
// StudyAidsPage
// ─────────────────────────────────────────────

export function StudyAidsPage() {
  const { subjectId } = useParams<{ subjectId: string }>();
  const [activeTab, setActiveTab] = useState<TabId>("summary");

  if (!subjectId) {
    return (
      <div style={{ padding: 32, color: "#C62828" }}>
        Invalid subject ID.
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        background: colors.white,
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
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Study Aids</h1>
        <p style={{ margin: "4px 0 0", fontSize: 13, opacity: 0.85 }}>
          AI-generated study materials for your subject
        </p>
      </div>

      {/* Tab bar */}
      <div
        style={{
          display: "flex",
          borderBottom: `2px solid ${colors.green100}`,
          background: colors.white,
          padding: "0 32px",
          overflowX: "auto",
        }}
        role="tablist"
        aria-label="Study aid types"
      >
        {TABS.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            style={{
              padding: "14px 20px",
              border: "none",
              borderBottom:
                activeTab === tab.id
                  ? `3px solid ${colors.green700}`
                  : "3px solid transparent",
              background: "transparent",
              color: activeTab === tab.id ? colors.green700 : colors.gray700,
              fontWeight: activeTab === tab.id ? 700 : 400,
              fontSize: 14,
              cursor: "pointer",
              whiteSpace: "nowrap",
              transition: "color 0.15s, border-color 0.15s",
              marginBottom: -2,
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div style={{ padding: "28px 32px", maxWidth: 900 }}>
        {activeTab === "summary" && <SummaryTab subjectId={subjectId} />}
        {activeTab === "flashcards" && <FlashcardsTab subjectId={subjectId} />}
        {activeTab === "conceptmap" && <ConceptMapTab subjectId={subjectId} />}
        {activeTab === "viva" && <VivaBankTab subjectId={subjectId} />}
      </div>
    </div>
  );
}

export default StudyAidsPage;
