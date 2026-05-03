/**
 * TestPage — MCQ test interface for practice and mock tests.
 *
 * Route: /subjects/:subjectId/test
 *
 * - Generates a practice test on mount (or uses testId from URL)
 * - Displays MCQ question cards with radio button options
 * - Mock test: shows countdown timer, auto-submits on expiry
 * - Submit button -> POST to /tests/:testId/submit -> shows results
 * - Results: each question shows check/cross, correct answer, explanation
 * - Score display: large percentage, green if >= 60%, red if < 60%
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { colors } from "../../styles/tokens.js";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

interface TestQuestion {
  id: string;
  questionText: string;
  options: string[];
  topicId: string;
  difficulty: number;
}

interface QuestionResult {
  questionId: string;
  isCorrect: boolean;
  correctAnswer: string;
  explanation: string;
}

interface TestResult {
  testId: string;
  scorePct: number;
  results: QuestionResult[];
}

// ─────────────────────────────────────────────
// API helpers
// ─────────────────────────────────────────────

const API_BASE = "/api/v1";

function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem("accessToken");
  return token ? { Authorization: `Bearer ${token}` } : {};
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
// Timer component
// ─────────────────────────────────────────────

function CountdownTimer({
  durationMins,
  onExpire,
}: {
  durationMins: number;
  onExpire: () => void;
}) {
  const [secondsLeft, setSecondsLeft] = useState(durationMins * 60);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    if (secondsLeft <= 0) {
      onExpireRef.current();
      return;
    }
    const timer = setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          clearInterval(timer);
          onExpireRef.current();
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [secondsLeft]);

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const isWarning = secondsLeft < 300; // < 5 minutes

  return (
    <div
      style={{
        padding: "8px 16px",
        borderRadius: 8,
        background: isWarning ? "#FFEBEE" : colors.green100,
        color: isWarning ? "#C62828" : colors.green900,
        fontWeight: 700,
        fontSize: 16,
        fontVariantNumeric: "tabular-nums",
        border: `1px solid ${isWarning ? "#EF9A9A" : colors.green500}`,
      }}
      aria-live="polite"
      aria-label={`Time remaining: ${mins} minutes ${secs} seconds`}
    >
      {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
    </div>
  );
}

// ─────────────────────────────────────────────
// Question card
// ─────────────────────────────────────────────

function QuestionCard({
  question,
  index,
  selectedAnswer,
  onSelect,
  result,
  showResults,
}: {
  question: TestQuestion;
  index: number;
  selectedAnswer: string;
  onSelect: (questionId: string, answer: string) => void;
  result?: QuestionResult;
  showResults: boolean;
}) {
  return (
    <div
      style={{
        border: `1px solid ${colors.green100}`,
        borderRadius: 12,
        padding: "20px 24px",
        background: colors.white,
        boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          marginBottom: 12,
          gap: 12,
        }}
      >
        <span
          style={{
            fontSize: 13,
            fontWeight: 700,
            color: colors.green700,
            flexShrink: 0,
          }}
        >
          Q{index + 1}
        </span>
        <span
          style={{
            fontSize: 11,
            padding: "2px 8px",
            borderRadius: 10,
            background: colors.gray100,
            color: colors.gray700,
            flexShrink: 0,
          }}
        >
          Difficulty {question.difficulty}/5
        </span>
      </div>

      <p
        style={{
          fontSize: 15,
          color: "#212121",
          lineHeight: 1.6,
          margin: "0 0 16px",
          fontWeight: 500,
        }}
      >
        {question.questionText}
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {question.options.map((option, optIdx) => {
          const isSelected = selectedAnswer === option;
          const isCorrect = result?.correctAnswer === option;
          const isWrong = showResults && isSelected && !result?.isCorrect;
          const isRight = showResults && isCorrect;

          let borderColor: string = colors.gray100;
          let bgColor: string = colors.white;
          let textColor = "#212121";

          if (showResults) {
            if (isRight) {
              borderColor = colors.green500;
              bgColor = "#E8F5E9";
              textColor = colors.green900;
            } else if (isWrong) {
              borderColor = "#EF9A9A";
              bgColor = "#FFEBEE";
              textColor = "#C62828";
            }
          } else if (isSelected) {
            borderColor = colors.green700;
            bgColor = colors.green100;
            textColor = colors.green900;
          }

          return (
            <label
              key={optIdx}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "10px 14px",
                borderRadius: 8,
                border: `1.5px solid ${borderColor}`,
                background: bgColor,
                cursor: showResults ? "default" : "pointer",
                transition: "border-color 0.15s, background 0.15s",
              }}
            >
              <input
                type="radio"
                name={`question-${question.id}`}
                value={option}
                checked={isSelected}
                onChange={() => !showResults && onSelect(question.id, option)}
                disabled={showResults}
                style={{ accentColor: colors.green700, flexShrink: 0 }}
                aria-label={option}
              />
              <span style={{ fontSize: 14, color: textColor, lineHeight: 1.5 }}>
                {option}
              </span>
              {showResults && isRight && (
                <span style={{ marginLeft: "auto", color: colors.green700, fontWeight: 700 }}>
                  ✓
                </span>
              )}
              {showResults && isWrong && (
                <span style={{ marginLeft: "auto", color: "#C62828", fontWeight: 700 }}>
                  ✗
                </span>
              )}
            </label>
          );
        })}
      </div>

      {showResults && result && (
        <div
          style={{
            marginTop: 14,
            padding: "12px 14px",
            borderRadius: 8,
            background: colors.gray100,
            fontSize: 13,
            color: colors.gray700,
            lineHeight: 1.6,
            borderLeft: `3px solid ${result.isCorrect ? colors.green500 : "#EF9A9A"}`,
          }}
        >
          <strong style={{ color: colors.green900, display: "block", marginBottom: 4 }}>
            Explanation:
          </strong>
          {result.explanation}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
// Score display
// ─────────────────────────────────────────────

function ScoreDisplay({ scorePct }: { scorePct: number }) {
  const isPassing = scorePct >= 60;
  return (
    <div
      style={{
        textAlign: "center",
        padding: "32px 24px",
        borderRadius: 16,
        background: isPassing ? "#E8F5E9" : "#FFEBEE",
        border: `2px solid ${isPassing ? colors.green500 : "#EF9A9A"}`,
        marginBottom: 32,
      }}
    >
      <div
        style={{
          fontSize: 64,
          fontWeight: 800,
          color: isPassing ? colors.green700 : "#C62828",
          lineHeight: 1,
          marginBottom: 8,
        }}
      >
        {Math.round(scorePct)}%
      </div>
      <div
        style={{
          fontSize: 18,
          fontWeight: 600,
          color: isPassing ? colors.green900 : "#B71C1C",
        }}
      >
        {isPassing ? "Well done!" : "Keep practicing"}
      </div>
      <div style={{ fontSize: 13, color: colors.gray700, marginTop: 4 }}>
        {isPassing
          ? "You passed this test. Great work!"
          : "Score below 60%. Review the explanations and try again."}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// TestPage
// ─────────────────────────────────────────────

export function TestPage() {
  const { subjectId } = useParams<{ subjectId: string }>();
  const [searchParams] = useSearchParams();
  const testType = (searchParams.get("type") ?? "practice") as "practice" | "mock";
  const durationMins = parseInt(searchParams.get("duration") ?? "60", 10);

  const [testId, setTestId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<TestQuestion[]>([]);
  const [answers, setAnswers] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  const generateTest = useCallback(async () => {
    if (!subjectId) return;
    setLoading(true);
    setError(null);
    try {
      let result: { testId: string; questions: TestQuestion[] };
      if (testType === "mock") {
        result = await postJson<{ testId: string; questions: TestQuestion[] }>(
          `${API_BASE}/tests/mock`,
          { subjectId, durationMins },
        );
      } else {
        result = await postJson<{ testId: string; questions: TestQuestion[] }>(
          `${API_BASE}/tests/practice`,
          { subjectId },
        );
      }
      setTestId(result.testId);
      setQuestions(result.questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate test");
    } finally {
      setLoading(false);
    }
  }, [subjectId, testType, durationMins]);

  useEffect(() => {
    void generateTest();
  }, [generateTest]);

  const handleSelect = (questionId: string, answer: string) => {
    setAnswers((prev) => new Map(prev).set(questionId, answer));
  };

  const handleSubmit = async () => {
    if (!testId) return;
    setSubmitting(true);
    setError(null);
    try {
      const answerList = questions.map((q) => ({
        questionId: q.id,
        answer: answers.get(q.id) ?? "",
      }));
      const result = await postJson<TestResult>(
        `${API_BASE}/tests/${testId}/submit`,
        { answers: answerList },
      );
      setTestResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit test");
    } finally {
      setSubmitting(false);
    }
  };

  const handleTimerExpire = useCallback(() => {
    if (!testResult && !submitting) {
      void handleSubmit();
    }
  }, [testResult, submitting, testId, questions, answers]);

  if (!subjectId) {
    return (
      <div style={{ padding: 32, color: "#C62828" }}>Invalid subject ID.</div>
    );
  }

  const answeredCount = answers.size;
  const totalCount = questions.length;
  const allAnswered = answeredCount === totalCount && totalCount > 0;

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
          padding: "16px 32px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div style={{ fontSize: 12, opacity: 0.8, marginBottom: 2 }}>
            Tensora by GreenTensor
          </div>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>
            {testType === "mock" ? "Mock Test" : "Practice Test"}
          </h1>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          {testType === "mock" && !testResult && testId && (
            <CountdownTimer durationMins={durationMins} onExpire={handleTimerExpire} />
          )}
          {!testResult && !loading && questions.length > 0 && (
            <span style={{ fontSize: 13, opacity: 0.9 }}>
              {answeredCount}/{totalCount} answered
            </span>
          )}
        </div>
      </div>

      <div style={{ maxWidth: 800, margin: "0 auto", padding: "28px 24px" }}>
        {/* Error */}
        {error && (
          <div
            style={{
              padding: "14px 18px",
              borderRadius: 8,
              background: "#FFEBEE",
              border: "1px solid #EF9A9A",
              color: "#C62828",
              marginBottom: 20,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span>{error}</span>
            <button
              onClick={() => void generateTest()}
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
        )}

        {/* Loading */}
        {loading && <Skeleton count={3} height={180} />}

        {/* Score display after submission */}
        {testResult && <ScoreDisplay scorePct={testResult.scorePct} />}

        {/* Questions */}
        {!loading && questions.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            {questions.map((q, i) => {
              const result = testResult?.results.find((r) => r.questionId === q.id);
              return (
                <QuestionCard
                  key={q.id}
                  question={q}
                  index={i}
                  selectedAnswer={answers.get(q.id) ?? ""}
                  onSelect={handleSelect}
                  result={result}
                  showResults={!!testResult}
                />
              );
            })}
          </div>
        )}

        {/* Submit button */}
        {!loading && !testResult && questions.length > 0 && (
          <div
            style={{
              marginTop: 28,
              display: "flex",
              justifyContent: "flex-end",
              alignItems: "center",
              gap: 16,
            }}
          >
            {!allAnswered && (
              <span style={{ fontSize: 13, color: colors.gray700 }}>
                {totalCount - answeredCount} question{totalCount - answeredCount !== 1 ? "s" : ""} unanswered
              </span>
            )}
            <button
              onClick={() => void handleSubmit()}
              disabled={submitting}
              style={{
                padding: "12px 28px",
                borderRadius: 8,
                border: "none",
                background: submitting ? colors.gray100 : colors.green700,
                color: submitting ? colors.gray700 : colors.white,
                cursor: submitting ? "not-allowed" : "pointer",
                fontSize: 15,
                fontWeight: 700,
                transition: "background 0.2s",
              }}
            >
              {submitting ? "Submitting…" : "Submit Test"}
            </button>
          </div>
        )}

        {/* Retry after results */}
        {testResult && (
          <div style={{ marginTop: 28, display: "flex", justifyContent: "center" }}>
            <button
              onClick={() => {
                setTestResult(null);
                setAnswers(new Map());
                setTestId(null);
                setQuestions([]);
                void generateTest();
              }}
              style={{
                padding: "12px 28px",
                borderRadius: 8,
                border: `2px solid ${colors.green700}`,
                background: "transparent",
                color: colors.green700,
                cursor: "pointer",
                fontSize: 15,
                fontWeight: 700,
              }}
            >
              Take Another Test
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default TestPage;
