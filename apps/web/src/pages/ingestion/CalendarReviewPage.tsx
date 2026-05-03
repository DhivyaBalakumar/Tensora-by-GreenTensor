/**
 * CalendarReviewPage — review, edit, and confirm extracted academic calendar entries.
 *
 * Displays extracted entries in an editable table. Each row supports inline editing
 * of subject name, entry type, and date. Users can add rows manually and confirm
 * the final set to save to the database.
 */

import { useState } from "react";
import { colors } from "../../styles/tokens.js";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

type EntryType = "exam" | "deadline" | "lab";

interface CalendarEntry {
  id: string; // local row id (not DB id)
  subjectName: string;
  entryType: EntryType;
  entryDate: string; // YYYY-MM-DD
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

let rowCounter = 0;
function newRowId(): string {
  return `row-${++rowCounter}`;
}

function emptyEntry(): CalendarEntry {
  return {
    id: newRowId(),
    subjectName: "",
    entryType: "exam",
    entryDate: "",
  };
}

// ─────────────────────────────────────────────
// Badge component
// ─────────────────────────────────────────────

function EntryTypeBadge({ type }: { type: EntryType }) {
  const badgeStyles: Record<EntryType, React.CSSProperties> = {
    exam: {
      background: colors.green100,
      color: colors.green700,
      border: `1px solid ${colors.green500}`,
    },
    deadline: {
      background: "#E3F2FD",
      color: colors.blue700,
      border: `1px solid ${colors.blue400}`,
    },
    lab: {
      background: "#F5F5F5",
      color: colors.gray700,
      border: "1px solid #BDBDBD",
    },
  };

  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 10px",
        borderRadius: 12,
        fontSize: 12,
        fontWeight: 600,
        textTransform: "uppercase",
        letterSpacing: "0.04em",
        ...badgeStyles[type],
      }}
    >
      {type}
    </span>
  );
}

// ─────────────────────────────────────────────
// Row component
// ─────────────────────────────────────────────

interface RowProps {
  entry: CalendarEntry;
  onChange: (updated: CalendarEntry) => void;
  onDelete: (id: string) => void;
}

function EntryRow({ entry, onChange, onDelete }: RowProps) {
  const [editing, setEditing] = useState(false);

  const inputStyle: React.CSSProperties = {
    border: `1px solid ${colors.green500}`,
    borderRadius: 4,
    padding: "4px 8px",
    fontSize: 14,
    outline: "none",
    fontFamily: "inherit",
    background: colors.white,
    color: colors.gray700,
    width: "100%",
    boxSizing: "border-box",
  };

  const cellStyle: React.CSSProperties = {
    padding: "10px 12px",
    verticalAlign: "middle",
    borderBottom: `1px solid ${colors.gray100}`,
  };

  return (
    <tr
      style={{ cursor: "pointer" }}
      onClick={() => setEditing(true)}
      onBlur={(e) => {
        // Only stop editing if focus leaves the row entirely
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setEditing(false);
        }
      }}
    >
      {/* Subject Name */}
      <td style={cellStyle}>
        {editing ? (
          <input
            aria-label="Subject name"
            style={inputStyle}
            value={entry.subjectName}
            onChange={(e) => onChange({ ...entry, subjectName: e.target.value })}
            onClick={(e) => e.stopPropagation()}
            autoFocus
          />
        ) : (
          <span style={{ fontSize: 14, color: colors.gray700 }}>
            {entry.subjectName || <em style={{ color: "#BDBDBD" }}>Click to edit</em>}
          </span>
        )}
      </td>

      {/* Entry Type */}
      <td style={cellStyle}>
        {editing ? (
          <select
            aria-label="Entry type"
            style={{ ...inputStyle, width: "auto" }}
            value={entry.entryType}
            onChange={(e) =>
              onChange({ ...entry, entryType: e.target.value as EntryType })
            }
            onClick={(e) => e.stopPropagation()}
          >
            <option value="exam">Exam</option>
            <option value="deadline">Deadline</option>
            <option value="lab">Lab</option>
          </select>
        ) : (
          <EntryTypeBadge type={entry.entryType} />
        )}
      </td>

      {/* Date */}
      <td style={cellStyle}>
        {editing ? (
          <input
            aria-label="Entry date"
            type="date"
            style={{ ...inputStyle, width: "auto" }}
            value={entry.entryDate}
            onChange={(e) => onChange({ ...entry, entryDate: e.target.value })}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <span style={{ fontSize: 14, color: colors.gray700 }}>
            {entry.entryDate || <em style={{ color: "#BDBDBD" }}>No date</em>}
          </span>
        )}
      </td>

      {/* Delete */}
      <td style={{ ...cellStyle, width: 48, textAlign: "center" }}>
        <button
          aria-label={`Delete entry for ${entry.subjectName}`}
          onClick={(e) => {
            e.stopPropagation();
            onDelete(entry.id);
          }}
          style={{
            background: "none",
            border: "none",
            cursor: "pointer",
            color: "#EF5350",
            fontSize: 18,
            lineHeight: 1,
            padding: 4,
            borderRadius: 4,
          }}
        >
          ×
        </button>
      </td>
    </tr>
  );
}

// ─────────────────────────────────────────────
// Main page
// ─────────────────────────────────────────────

interface CalendarReviewPageProps {
  /** Initial entries from the upload response (optional — page can also start empty) */
  initialEntries?: CalendarEntry[];
}

export function CalendarReviewPage({ initialEntries = [] }: CalendarReviewPageProps) {
  const [entries, setEntries] = useState<CalendarEntry[]>(
    initialEntries.length > 0
      ? initialEntries.map((e) => ({ ...e, id: newRowId() }))
      : [],
  );
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleChange(updated: CalendarEntry) {
    setEntries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
  }

  function handleDelete(id: string) {
    setEntries((prev) => prev.filter((e) => e.id !== id));
  }

  function handleAddRow() {
    setEntries((prev) => [...prev, emptyEntry()]);
  }

  async function handleConfirm() {
    setError(null);
    setSaving(true);
    try {
      const payload = entries.map(({ subjectName, entryType, entryDate }) => ({
        subjectName,
        entryType,
        entryDate,
      }));

      const res = await fetch("/api/v1/ingestion/calendar/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ entries: payload }),
      });

      if (!res.ok) {
        const body = (await res.json()) as { error?: { message?: string } };
        throw new Error(body.error?.message ?? `Server error ${res.status}`);
      }

      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save calendar entries");
    } finally {
      setSaving(false);
    }
  }

  // ─── Styles ───────────────────────────────

  const pageStyle: React.CSSProperties = {
    minHeight: "100vh",
    background: colors.white,
    fontFamily: "system-ui, sans-serif",
    padding: "32px 24px",
    maxWidth: 900,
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

  const tableStyle: React.CSSProperties = {
    width: "100%",
    borderCollapse: "collapse",
    background: colors.white,
    borderRadius: 8,
    overflow: "hidden",
    boxShadow: "0 1px 4px rgba(0,0,0,0.08)",
  };

  const thStyle: React.CSSProperties = {
    padding: "12px 12px",
    textAlign: "left",
    fontSize: 12,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    color: colors.green700,
    background: colors.green100,
    borderBottom: `2px solid ${colors.green500}`,
  };

  return (
    <div style={pageStyle}>
      <h1 style={headingStyle}>Academic Calendar Review</h1>
      <p style={subheadingStyle}>
        Review and correct the extracted calendar entries before saving. Click any row to edit.
      </p>

      {/* Error banner */}
      {error && (
        <div
          role="alert"
          style={{
            background: "#FFEBEE",
            border: "1px solid #EF9A9A",
            borderRadius: 6,
            padding: "12px 16px",
            marginBottom: 20,
            color: "#C62828",
            fontSize: 14,
          }}
        >
          <strong>Error:</strong> {error}
        </div>
      )}

      {/* Success banner */}
      {saved && (
        <div
          role="status"
          style={{
            background: colors.green100,
            border: `1px solid ${colors.green500}`,
            borderRadius: 6,
            padding: "12px 16px",
            marginBottom: 20,
            color: colors.green700,
            fontSize: 14,
          }}
        >
          Calendar entries saved successfully.
        </div>
      )}

      {/* Table */}
      {entries.length === 0 ? (
        <div
          style={{
            textAlign: "center",
            padding: "48px 24px",
            color: colors.gray700,
            background: colors.gray100,
            borderRadius: 8,
            marginBottom: 20,
          }}
        >
          No entries yet. Add one below or upload a calendar file.
        </div>
      ) : (
        <table style={tableStyle} aria-label="Calendar entries">
          <thead>
            <tr>
              <th style={thStyle}>Subject</th>
              <th style={thStyle}>Type</th>
              <th style={thStyle}>Date</th>
              <th style={{ ...thStyle, width: 48 }} aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <EntryRow
                key={entry.id}
                entry={entry}
                onChange={handleChange}
                onDelete={handleDelete}
              />
            ))}
          </tbody>
        </table>
      )}

      {/* Actions */}
      <div
        style={{
          display: "flex",
          gap: 12,
          marginTop: 20,
          flexWrap: "wrap",
        }}
      >
        <button
          onClick={handleAddRow}
          style={{
            padding: "10px 20px",
            background: colors.white,
            border: `2px solid ${colors.green700}`,
            borderRadius: 6,
            color: colors.green700,
            fontWeight: 600,
            fontSize: 14,
            cursor: "pointer",
            fontFamily: "inherit",
          }}
        >
          + Add entry
        </button>

        <button
          onClick={() => void handleConfirm()}
          disabled={saving || entries.length === 0}
          style={{
            padding: "10px 24px",
            background: saving || entries.length === 0 ? colors.green100 : colors.green700,
            border: "none",
            borderRadius: 6,
            color: colors.white,
            fontWeight: 600,
            fontSize: 14,
            cursor: saving || entries.length === 0 ? "not-allowed" : "pointer",
            fontFamily: "inherit",
            transition: "background 0.15s",
          }}
          aria-busy={saving}
        >
          {saving ? "Saving…" : "Confirm & Save"}
        </button>
      </div>
    </div>
  );
}
