/**
 * Academic calendar extractor — detect exam dates, deadlines, and lab sessions
 * from free-form text using regex patterns.
 */

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export type CalendarEntryType = "exam" | "deadline" | "lab";

export interface CalendarEntry {
  subjectName: string;
  entryType: CalendarEntryType;
  entryDate: string; // ISO date string: YYYY-MM-DD
}

// ─────────────────────────────────────────────
// Keyword patterns
// ─────────────────────────────────────────────

const EXAM_KEYWORDS = /\b(exam|final|midterm|test|quiz|assessment)\b/i;
const DEADLINE_KEYWORDS = /\b(due|submission|submit|assignment|deadline|project)\b/i;
const LAB_KEYWORDS = /\b(lab|laboratory|practical|workshop|tutorial|session)\b/i;

// ─────────────────────────────────────────────
// Date patterns
// ─────────────────────────────────────────────

// DD/MM/YYYY or MM/DD/YYYY (we'll try both interpretations)
const DATE_SLASH = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/;

// DD-MM-YYYY or MM-DD-YYYY
const DATE_DASH = /\b(\d{1,2})-(\d{1,2})-(\d{4})\b/;

// "15 Nov 2025" or "15 November 2025"
const DATE_DMY_WORD = /\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{4})\b/i;

// "November 15, 2025" or "Nov 15, 2025"
const DATE_MDY_WORD = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),?\s+(\d{4})\b/i;

// ─────────────────────────────────────────────
// Month name → number map
// ─────────────────────────────────────────────

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

// ─────────────────────────────────────────────
// Date parsing helpers
// ─────────────────────────────────────────────

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function toIso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * Try to extract an ISO date string from a line of text.
 * Returns null if no recognizable date is found.
 */
function extractDate(line: string): string | null {
  // "15 Nov 2025" / "15 November 2025"
  const dmyWord = DATE_DMY_WORD.exec(line);
  if (dmyWord) {
    const day = parseInt(dmyWord[1]!, 10);
    const month = MONTH_MAP[dmyWord[2]!.toLowerCase()] ?? 0;
    const year = parseInt(dmyWord[3]!, 10);
    return toIso(year, month, day);
  }

  // "November 15, 2025" / "Nov 15, 2025"
  const mdyWord = DATE_MDY_WORD.exec(line);
  if (mdyWord) {
    const month = MONTH_MAP[mdyWord[1]!.toLowerCase()] ?? 0;
    const day = parseInt(mdyWord[2]!, 10);
    const year = parseInt(mdyWord[3]!, 10);
    return toIso(year, month, day);
  }

  // DD/MM/YYYY — assume day-first for academic calendars
  const slashMatch = DATE_SLASH.exec(line);
  if (slashMatch) {
    const a = parseInt(slashMatch[1]!, 10);
    const b = parseInt(slashMatch[2]!, 10);
    const year = parseInt(slashMatch[3]!, 10);
    // If first number > 12, it must be the day
    if (a > 12) {
      return toIso(year, b, a);
    }
    // Otherwise assume DD/MM
    return toIso(year, b, a);
  }

  // DD-MM-YYYY
  const dashMatch = DATE_DASH.exec(line);
  if (dashMatch) {
    const a = parseInt(dashMatch[1]!, 10);
    const b = parseInt(dashMatch[2]!, 10);
    const year = parseInt(dashMatch[3]!, 10);
    if (a > 12) {
      return toIso(year, b, a);
    }
    return toIso(year, b, a);
  }

  return null;
}

/**
 * Determine the entry type from a line of text.
 */
function detectEntryType(line: string): CalendarEntryType | null {
  if (EXAM_KEYWORDS.test(line)) return "exam";
  if (DEADLINE_KEYWORDS.test(line)) return "deadline";
  if (LAB_KEYWORDS.test(line)) return "lab";
  return null;
}

/**
 * Extract a subject name from a line.
 * Heuristic: take the first "word group" before the keyword, or after a colon.
 */
function extractSubjectName(line: string): string {
  // Try "Subject: keyword date" pattern
  const colonMatch = /^([^:]+):/i.exec(line);
  if (colonMatch) {
    return colonMatch[1]!.trim();
  }

  // Try to grab words before the keyword (up to 5 words)
  const keywordMatch =
    /^((?:\w+\s+){1,5}?)(?:exam|final|midterm|test|quiz|assessment|due|submission|submit|assignment|deadline|project|lab|laboratory|practical|workshop|tutorial|session)\b/i.exec(
      line,
    );
  if (keywordMatch && keywordMatch[1]!.trim().length > 0) {
    return keywordMatch[1]!.trim();
  }

  // Fall back to "Unknown Subject"
  return "Unknown Subject";
}

// ─────────────────────────────────────────────
// Main extractor
// ─────────────────────────────────────────────

/**
 * Extract calendar entries from free-form text.
 * Scans each line for keyword + date combinations.
 */
export function extractCalendarEntries(text: string): CalendarEntry[] {
  const entries: CalendarEntry[] = [];
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.length === 0) continue;

    const entryType = detectEntryType(line);
    if (!entryType) continue;

    const entryDate = extractDate(line);
    if (!entryDate) continue;

    const subjectName = extractSubjectName(line);

    entries.push({ subjectName, entryType, entryDate });
  }

  return entries;
}
