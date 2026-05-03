/**
 * SustainabilityPage — Tensora by GreenTensor
 *
 * Sections:
 *   1. Carbon Score card (session / week / semester)
 *   2. Water Usage card (session / week / semester)
 *   3. Carbon comparison statement
 *   4. Grid Carbon Intensity gauge (live, green/amber/red)
 *   5. Green Study Mode toggle
 *   6. "Powered by Carbon-Efficient AI" badge
 *   7. Badges shelf
 *   8. Carbon Offset CTA
 *   9. Weekly report modal
 */

import React, { useCallback, useEffect, useState } from "react";
import { colors } from "../../styles/tokens.js";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

interface SessionData {
  carbonScore: number;
  waterScore: number;
  tokensUsed: number;
  recordedAt: string | null;
}

interface AggData {
  carbonScore: number;
  waterScore: number;
  tokensUsed: number;
  sessionCount: number;
}

interface Badge {
  id: string;
  badge_type: string;
  semester: string;
  awarded_at: string;
}

interface Dashboard {
  session: SessionData;
  week: AggData;
  semester: AggData;
  gridIntensity: number;
  greenMode: boolean;
  greenModeSavings?: number;
  badges: Badge[];
}

interface WeeklyReport {
  currentWeek: {
    carbonScore: number;
    waterScore: number;
    tokensUsed: number;
    sessionCount: number;
    startDate: string;
    endDate: string;
  };
  priorWeek: {
    carbonScore: number;
    waterScore: number;
    tokensUsed: number;
    sessionCount: number;
    startDate: string;
    endDate: string;
  };
  featuresBreakdown: Array<{ feature: string; sessionCount: number; carbonScore: number }>;
  carbonTrend: number;
}

interface OffsetResult {
  certificateRef: string;
  amountGco2e: number;
  costUsd: number;
  provider: string;
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function gridColor(intensity: number): string {
  if (intensity < 150) return colors.green500;
  if (intensity <= 300) return "#FF8F00"; // amber
  return "#D32F2F"; // red
}

function gridLabel(intensity: number): string {
  if (intensity < 150) return "Low carbon";
  if (intensity <= 300) return "Medium carbon";
  return "High carbon";
}

function carbonToKm(gco2e: number): number {
  return gco2e / 120;
}

function badgeEmoji(badgeType: string): string {
  switch (badgeType) {
    case "carbon_conscious_learner":
      return "🌱";
    case "green_study_streak":
      return "⚡";
    default:
      return "🏅";
  }
}

function badgeLabel(badgeType: string): string {
  switch (badgeType) {
    case "carbon_conscious_learner":
      return "Carbon Conscious Learner";
    case "green_study_streak":
      return "Green Study Streak";
    default:
      return badgeType.replace(/_/g, " ");
  }
}

function fmt(n: number, decimals = 4): string {
  return n.toFixed(decimals);
}

// ─────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────

const pageStyle: React.CSSProperties = {
  minHeight: "100vh",
  background: colors.gray100,
  fontFamily: "system-ui, sans-serif",
  padding: "2rem",
  color: "#212121",
};

const headingStyle: React.CSSProperties = {
  fontSize: "1.75rem",
  fontWeight: 700,
  color: colors.green700,
  marginBottom: "0.25rem",
};

const subheadingStyle: React.CSSProperties = {
  fontSize: "0.95rem",
  color: colors.gray700,
  marginBottom: "2rem",
};

const gridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
  gap: "1.25rem",
  marginBottom: "1.5rem",
};

function cardStyle(accent?: string): React.CSSProperties {
  return {
    background: colors.white,
    borderRadius: "12px",
    padding: "1.25rem 1.5rem",
    boxShadow: "0 1px 4px rgba(0,0,0,0.08)",
    borderTop: accent ? `4px solid ${accent}` : undefined,
  };
}

const cardTitleStyle: React.CSSProperties = {
  fontSize: "0.8rem",
  fontWeight: 600,
  textTransform: "uppercase",
  letterSpacing: "0.05em",
  color: colors.gray700,
  marginBottom: "0.75rem",
};

const bigNumberStyle: React.CSSProperties = {
  fontSize: "2rem",
  fontWeight: 700,
  color: colors.green700,
};

const unitStyle: React.CSSProperties = {
  fontSize: "0.85rem",
  color: colors.gray700,
  marginLeft: "4px",
};

const rowStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  fontSize: "0.85rem",
  color: colors.gray700,
  marginTop: "0.4rem",
};

const skeletonStyle: React.CSSProperties = {
  background: "#E0E0E0",
  borderRadius: "6px",
  height: "1.5rem",
  width: "60%",
  animation: "pulse 1.5s ease-in-out infinite",
};

const errorStyle: React.CSSProperties = {
  color: "#D32F2F",
  background: "#FFEBEE",
  borderRadius: "8px",
  padding: "1rem",
  marginBottom: "1rem",
};

// ─────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────

function Skeleton(): React.ReactElement {
  return <div style={skeletonStyle} aria-hidden="true" />;
}

interface MetricRowProps {
  label: string;
  value: string;
  unit: string;
}

function MetricRow({ label, value, unit }: MetricRowProps): React.ReactElement {
  return (
    <div style={rowStyle}>
      <span>{label}</span>
      <span>
        <strong>{value}</strong> {unit}
      </span>
    </div>
  );
}

// ─────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────

export function SustainabilityPage(): React.ReactElement {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Green mode toggle state
  const [greenModeLoading, setGreenModeLoading] = useState(false);
  const [greenModeError, setGreenModeError] = useState<string | null>(null);

  // Offset state
  const [offsetLoading, setOffsetLoading] = useState(false);
  const [offsetResult, setOffsetResult] = useState<OffsetResult | null>(null);
  const [offsetError, setOffsetError] = useState<string | null>(null);

  // Weekly report modal
  const [reportOpen, setReportOpen] = useState(false);
  const [report, setReport] = useState<WeeklyReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/sustainability/dashboard");
      if (!res.ok) {
        const data = (await res.json()) as { error?: { message?: string } };
        throw new Error(data.error?.message ?? "Failed to load dashboard");
      }
      const data = (await res.json()) as Dashboard;
      setDashboard(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDashboard();
  }, [fetchDashboard]);

  async function handleGreenModeToggle(): Promise<void> {
    if (!dashboard || greenModeLoading) return;
    setGreenModeLoading(true);
    setGreenModeError(null);
    try {
      const res = await fetch("/api/v1/sustainability/green-mode", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !dashboard.greenMode }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: { message?: string } };
        throw new Error(data.error?.message ?? "Failed to update Green Study Mode");
      }
      const data = (await res.json()) as { greenMode: boolean };
      setDashboard((prev) => (prev ? { ...prev, greenMode: data.greenMode } : prev));
    } catch (err) {
      setGreenModeError(err instanceof Error ? err.message : "An error occurred");
    } finally {
      setGreenModeLoading(false);
    }
  }

  async function handlePurchaseOffset(): Promise<void> {
    if (!dashboard || offsetLoading) return;
    setOffsetLoading(true);
    setOffsetError(null);
    setOffsetResult(null);
    try {
      const amountGco2e = dashboard.semester.carbonScore;
      if (amountGco2e <= 0) {
        throw new Error("No carbon to offset this semester");
      }
      const res = await fetch("/api/v1/sustainability/offset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountGco2e }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: { message?: string } };
        throw new Error(data.error?.message ?? "Failed to purchase offset");
      }
      const data = (await res.json()) as OffsetResult;
      setOffsetResult(data);
    } catch (err) {
      setOffsetError(err instanceof Error ? err.message : "An error occurred");
    } finally {
      setOffsetLoading(false);
    }
  }

  async function handleOpenReport(): Promise<void> {
    setReportOpen(true);
    if (report) return;
    setReportLoading(true);
    setReportError(null);
    try {
      const res = await fetch("/api/v1/sustainability/report/weekly");
      if (!res.ok) {
        const data = (await res.json()) as { error?: { message?: string } };
        throw new Error(data.error?.message ?? "Failed to load report");
      }
      const data = (await res.json()) as WeeklyReport;
      setReport(data);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : "An error occurred");
    } finally {
      setReportLoading(false);
    }
  }

  // ── Render ──

  if (error) {
    return (
      <div style={pageStyle}>
        <div style={errorStyle} role="alert">
          {error}
        </div>
        <button
          type="button"
          onClick={() => void fetchDashboard()}
          style={{
            padding: "8px 20px",
            background: colors.green700,
            color: colors.white,
            border: "none",
            borderRadius: "8px",
            cursor: "pointer",
            fontWeight: 600,
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  const intensityColor = dashboard ? gridColor(dashboard.gridIntensity) : colors.green500;
  const intensityLabel = dashboard ? gridLabel(dashboard.gridIntensity) : "";
  const kmEquivalent = dashboard ? carbonToKm(dashboard.session.carbonScore) : 0;

  return (
    <div style={pageStyle}>
      {/* Header */}
      <h1 style={headingStyle}>Sustainability Dashboard</h1>
      <p style={subheadingStyle}>
        Track your AI compute carbon and water footprint in real time.
      </p>

      {/* "Powered by Carbon-Efficient AI" badge */}
      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "6px",
          background: colors.green100,
          color: colors.green900,
          borderRadius: "9999px",
          padding: "4px 14px",
          fontSize: "0.8rem",
          fontWeight: 600,
          marginBottom: "1.5rem",
        }}
        aria-label="Powered by Carbon-Efficient AI"
      >
        �� Powered by Carbon-Efficient AI
      </div>

      {/* Row 1: Carbon Score + Water Usage */}
      <div style={gridStyle}>
        {/* Carbon Score card */}
        <div style={cardStyle(colors.green500)}>
          <div style={cardTitleStyle}>Carbon Score</div>
          {loading ? (
            <Skeleton />
          ) : (
            <>
              <div>
                <span style={bigNumberStyle}>
                  {fmt(dashboard?.session.carbonScore ?? 0)}
                </span>
                <span style={unitStyle}>gCO₂e</span>
              </div>
              <MetricRow
                label="This week"
                value={fmt(dashboard?.week.carbonScore ?? 0)}
                unit="gCO₂e"
              />
              <MetricRow
                label="This semester"
                value={fmt(dashboard?.semester.carbonScore ?? 0)}
                unit="gCO₂e"
              />
              {dashboard?.greenModeSavings !== undefined && (
                <div
                  style={{
                    marginTop: "0.5rem",
                    fontSize: "0.8rem",
                    color: colors.green700,
                    fontWeight: 600,
                  }}
                >
                  🌿 {dashboard.greenModeSavings.toFixed(0)}% savings vs standard mode
                </div>
              )}
            </>
          )}
        </div>

        {/* Water Usage card */}
        <div style={cardStyle(colors.blue400)}>
          <div style={cardTitleStyle}>Water Usage</div>
          {loading ? (
            <Skeleton />
          ) : (
            <>
              <div>
                <span style={{ ...bigNumberStyle, color: colors.blue700 }}>
                  {fmt(dashboard?.session.waterScore ?? 0)}
                </span>
                <span style={unitStyle}>liters</span>
              </div>
              <MetricRow
                label="This week"
                value={fmt(dashboard?.week.waterScore ?? 0)}
                unit="L"
              />
              <MetricRow
                label="This semester"
                value={fmt(dashboard?.semester.waterScore ?? 0)}
                unit="L"
              />
            </>
          )}
        </div>

        {/* Grid Carbon Intensity gauge */}
        <div style={cardStyle(intensityColor)}>
          <div style={cardTitleStyle}>Grid Carbon Intensity</div>
          {loading ? (
            <Skeleton />
          ) : (
            <>
              <div>
                <span style={{ ...bigNumberStyle, color: intensityColor }}>
                  {dashboard?.gridIntensity.toFixed(0) ?? "—"}
                </span>
                <span style={unitStyle}>gCO₂e/kWh</span>
              </div>
              <div
                style={{
                  marginTop: "0.5rem",
                  display: "inline-block",
                  background: intensityColor,
                  color: colors.white,
                  borderRadius: "9999px",
                  padding: "2px 10px",
                  fontSize: "0.78rem",
                  fontWeight: 600,
                }}
                aria-label={`Grid intensity: ${intensityLabel}`}
              >
                {intensityLabel}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Carbon comparison callout */}
      {!loading && dashboard && (
        <div
          style={{
            background: colors.green100,
            borderRadius: "10px",
            padding: "1rem 1.5rem",
            marginBottom: "1.5rem",
            color: colors.green900,
            fontSize: "0.95rem",
          }}
          role="note"
          aria-label="Carbon comparison"
        >
          🚗 Your last session used the same carbon as driving{" "}
          <strong>{kmEquivalent.toFixed(4)} km</strong> in an average passenger vehicle.
        </div>
      )}

      {/* Green Study Mode toggle */}
      <div style={{ ...cardStyle(), marginBottom: "1.5rem" }}>
        <div style={cardTitleStyle}>Green Study Mode</div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "1rem",
          }}
        >
          <p style={{ margin: 0, fontSize: "0.9rem", color: colors.gray700, maxWidth: "420px" }}>
            Defer non-urgent AI jobs to low-carbon grid windows. Reduces your carbon footprint
            by up to 20%.
          </p>
          {loading ? (
            <Skeleton />
          ) : (
            <div
              role="group"
              aria-label="Green Study Mode toggle"
              style={{
                display: "inline-flex",
                borderRadius: "9999px",
                border: `1.5px solid ${colors.green700}`,
                overflow: "hidden",
              }}
            >
              {(["Off", "On"] as const).map((label) => {
                const isOn = label === "On";
                const isActive = dashboard?.greenMode === isOn;
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={isActive}
                    aria-label={`Green Study Mode ${label}${isActive ? " (active)" : ""}`}
                    disabled={greenModeLoading}
                    onClick={() => void handleGreenModeToggle()}
                    style={{
                      padding: "6px 20px",
                      fontSize: "0.875rem",
                      fontWeight: isActive ? 600 : 400,
                      cursor: greenModeLoading ? "not-allowed" : "pointer",
                      border: "none",
                      outline: "none",
                      transition: "background-color 0.15s ease, color 0.15s ease",
                      backgroundColor: isActive ? colors.green700 : colors.white,
                      color: isActive ? colors.white : colors.gray700,
                      opacity: greenModeLoading ? 0.6 : 1,
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {greenModeError && (
          <p role="alert" style={{ marginTop: "8px", fontSize: "0.8rem", color: "#D32F2F" }}>
            {greenModeError}
          </p>
        )}
      </div>

      {/* Badges shelf */}
      <div style={{ ...cardStyle(), marginBottom: "1.5rem" }}>
        <div style={cardTitleStyle}>Sustainability Badges</div>
        {loading ? (
          <Skeleton />
        ) : dashboard?.badges.length === 0 ? (
          <p style={{ fontSize: "0.9rem", color: colors.gray700, margin: 0 }}>
            No badges earned yet this semester. Keep studying sustainably!
          </p>
        ) : (
          <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
            {dashboard?.badges.map((badge) => (
              <div
                key={badge.id}
                style={{
                  background: colors.green100,
                  borderRadius: "10px",
                  padding: "0.75rem 1rem",
                  textAlign: "center",
                  minWidth: "120px",
                }}
                aria-label={`Badge: ${badgeLabel(badge.badge_type)}`}
              >
                <div style={{ fontSize: "2rem" }}>{badgeEmoji(badge.badge_type)}</div>
                <div
                  style={{
                    fontSize: "0.78rem",
                    fontWeight: 600,
                    color: colors.green900,
                    marginTop: "4px",
                  }}
                >
                  {badgeLabel(badge.badge_type)}
                </div>
                <div style={{ fontSize: "0.7rem", color: colors.gray700, marginTop: "2px" }}>
                  {badge.semester}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Carbon Offset CTA */}
      <div style={{ ...cardStyle(colors.green700), marginBottom: "1.5rem" }}>
        <div style={cardTitleStyle}>Carbon Offset</div>
        {loading ? (
          <Skeleton />
        ) : (
          <>
            <p style={{ fontSize: "0.9rem", color: colors.gray700, marginTop: 0 }}>
              Semester total:{" "}
              <strong>{fmt(dashboard?.semester.carbonScore ?? 0)} gCO₂e</strong>
              {" — "}
              estimated offset cost:{" "}
              <strong>
                ${((( dashboard?.semester.carbonScore ?? 0) / 1000) * 15).toFixed(4)} USD
              </strong>
            </p>

            {offsetResult ? (
              <div
                style={{
                  background: colors.green100,
                  borderRadius: "8px",
                  padding: "0.75rem 1rem",
                  fontSize: "0.85rem",
                  color: colors.green900,
                }}
                role="status"
                aria-live="polite"
              >
                ✅ Offset purchased! Certificate:{" "}
                <strong>{offsetResult.certificateRef}</strong>
                <br />
                Amount: {fmt(offsetResult.amountGco2e)} gCO₂e — Cost: $
                {offsetResult.costUsd.toFixed(4)} — Provider: {offsetResult.provider}
              </div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={offsetLoading || (dashboard?.semester.carbonScore ?? 0) <= 0}
                  onClick={() => void handlePurchaseOffset()}
                  style={{
                    padding: "8px 20px",
                    background: colors.green700,
                    color: colors.white,
                    border: "none",
                    borderRadius: "8px",
                    cursor:
                      offsetLoading || (dashboard?.semester.carbonScore ?? 0) <= 0
                        ? "not-allowed"
                        : "pointer",
                    fontWeight: 600,
                    fontSize: "0.9rem",
                    opacity: offsetLoading ? 0.7 : 1,
                  }}
                  aria-label="Purchase carbon offset for this semester"
                >
                  {offsetLoading ? "Processing…" : "Purchase Offset"}
                </button>
                {offsetError && (
                  <p role="alert" style={{ marginTop: "8px", fontSize: "0.8rem", color: "#D32F2F" }}>
                    {offsetError}
                  </p>
                )}
              </>
            )}
          </>
        )}
      </div>

      {/* Weekly Report */}
      <div style={{ ...cardStyle(), marginBottom: "1.5rem" }}>
        <div style={cardTitleStyle}>Weekly Sustainability Report</div>
        <button
          type="button"
          onClick={() => void handleOpenReport()}
          style={{
            padding: "8px 20px",
            background: colors.blue700,
            color: colors.white,
            border: "none",
            borderRadius: "8px",
            cursor: "pointer",
            fontWeight: 600,
            fontSize: "0.9rem",
          }}
          aria-label="Download weekly sustainability report"
        >
          Download Weekly Report
        </button>
      </div>

      {/* Weekly Report Modal */}
      {reportOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Weekly Sustainability Report"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: "1rem",
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setReportOpen(false);
          }}
        >
          <div
            style={{
              background: colors.white,
              borderRadius: "14px",
              padding: "2rem",
              maxWidth: "560px",
              width: "100%",
              maxHeight: "80vh",
              overflowY: "auto",
              boxShadow: "0 8px 32px rgba(0,0,0,0.18)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "1.25rem",
              }}
            >
              <h2 style={{ margin: 0, fontSize: "1.2rem", color: colors.green700 }}>
                Weekly Sustainability Report
              </h2>
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                aria-label="Close report"
                style={{
                  background: "none",
                  border: "none",
                  fontSize: "1.4rem",
                  cursor: "pointer",
                  color: colors.gray700,
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            </div>

            {reportLoading && <Skeleton />}
            {reportError && (
              <p role="alert" style={{ color: "#D32F2F" }}>
                {reportError}
              </p>
            )}
            {report && (
              <>
                <div style={{ marginBottom: "1rem" }}>
                  <strong>Current week</strong> ({report.currentWeek.startDate} →{" "}
                  {report.currentWeek.endDate})
                  <MetricRow
                    label="Carbon"
                    value={fmt(report.currentWeek.carbonScore)}
                    unit="gCO₂e"
                  />
                  <MetricRow
                    label="Water"
                    value={fmt(report.currentWeek.waterScore)}
                    unit="L"
                  />
                  <MetricRow
                    label="Sessions"
                    value={String(report.currentWeek.sessionCount)}
                    unit=""
                  />
                </div>
                <div style={{ marginBottom: "1rem" }}>
                  <strong>Prior week</strong> ({report.priorWeek.startDate} →{" "}
                  {report.priorWeek.endDate})
                  <MetricRow
                    label="Carbon"
                    value={fmt(report.priorWeek.carbonScore)}
                    unit="gCO₂e"
                  />
                  <MetricRow
                    label="Water"
                    value={fmt(report.priorWeek.waterScore)}
                    unit="L"
                  />
                  <MetricRow
                    label="Sessions"
                    value={String(report.priorWeek.sessionCount)}
                    unit=""
                  />
                </div>
                <div
                  style={{
                    background:
                      report.carbonTrend <= 0 ? colors.green100 : "#FFF3E0",
                    borderRadius: "8px",
                    padding: "0.6rem 1rem",
                    fontSize: "0.85rem",
                    color: report.carbonTrend <= 0 ? colors.green900 : "#E65100",
                    marginBottom: "1rem",
                  }}
                >
                  {report.carbonTrend <= 0
                    ? `✅ Carbon down ${Math.abs(report.carbonTrend).toFixed(1)}% vs prior week`
                    : `⚠️ Carbon up ${report.carbonTrend.toFixed(1)}% vs prior week`}
                </div>
                {report.featuresBreakdown.length > 0 && (
                  <div>
                    <strong style={{ fontSize: "0.85rem" }}>Features breakdown</strong>
                    {report.featuresBreakdown.map((f) => (
                      <MetricRow
                        key={f.feature}
                        label={f.feature}
                        value={fmt(f.carbonScore)}
                        unit="gCO₂e"
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default SustainabilityPage;
