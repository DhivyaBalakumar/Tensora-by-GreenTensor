/**
 * TheoryPracticalToggle — pill-style toggle switch for Theory / Practical mode.
 *
 * - Active option: green700 background, white text
 * - Inactive option: white background, gray700 text
 * - Calls PUT /api/v1/subjects/:subjectId/mode on click
 * - Accessible: role="group", aria-pressed on each button
 */

import React, { useState } from "react";
import { colors } from "../styles/tokens.js";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

type Mode = "theory" | "practical";

export interface TheoryPracticalToggleProps {
  /** The subject UUID */
  subjectId: string;
  /** The currently active mode */
  currentMode: Mode;
  /** Called after a successful mode change with the new mode */
  onModeChange?: (newMode: Mode) => void;
}

// ─────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────

const containerStyle: React.CSSProperties = {
  display: "inline-flex",
  borderRadius: "9999px",
  border: `1.5px solid ${colors.green700}`,
  overflow: "hidden",
  backgroundColor: colors.white,
};

function buttonStyle(active: boolean, disabled: boolean): React.CSSProperties {
  return {
    padding: "6px 20px",
    fontSize: "0.875rem",
    fontWeight: active ? 600 : 400,
    lineHeight: "1.5",
    cursor: disabled ? "not-allowed" : "pointer",
    border: "none",
    outline: "none",
    transition: "background-color 0.15s ease, color 0.15s ease",
    backgroundColor: active ? colors.green700 : colors.white,
    color: active ? colors.white : colors.gray700,
    opacity: disabled ? 0.6 : 1,
  };
}

// ─────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────

export function TheoryPracticalToggle({
  subjectId,
  currentMode,
  onModeChange,
}: TheoryPracticalToggleProps): React.ReactElement {
  const [activeMode, setActiveMode] = useState<Mode>(currentMode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleToggle(mode: Mode): Promise<void> {
    if (mode === activeMode || loading) return;

    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/v1/subjects/${subjectId}/mode`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });

      if (!response.ok) {
        const data = (await response.json()) as { error?: { message?: string } };
        throw new Error(data.error?.message ?? "Failed to update mode");
      }

      setActiveMode(mode);
      onModeChange?.(mode);
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
    } finally {
      setLoading(false);
    }
  }

  const modes: { value: Mode; label: string }[] = [
    { value: "theory", label: "Theory" },
    { value: "practical", label: "Practical" },
  ];

  return (
    <div>
      <div
        role="group"
        aria-label="Study mode toggle"
        style={containerStyle}
      >
        {modes.map(({ value, label }) => {
          const isActive = activeMode === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={isActive}
              aria-label={`${label} mode${isActive ? " (active)" : ""}`}
              disabled={loading}
              onClick={() => void handleToggle(value)}
              style={buttonStyle(isActive, loading)}
            >
              {label}
            </button>
          );
        })}
      </div>
      {error && (
        <p
          role="alert"
          style={{
            marginTop: "4px",
            fontSize: "0.75rem",
            color: "#d32f2f",
          }}
        >
          {error}
        </p>
      )}
    </div>
  );
}

export default TheoryPracticalToggle;
