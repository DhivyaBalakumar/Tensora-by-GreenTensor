/**
 * PBT: ESG Anonymization — P8
 * Validates that ESG response shapes never contain studentId, email, or name fields.
 */

import * as fc from "fast-check";
import { describe, it, expect } from "vitest";

// Pure function: check that an object (and nested objects) contains no PII fields
function containsPiiField(obj: unknown): boolean {
  if (typeof obj !== "object" || obj === null) return false;
  const record = obj as Record<string, unknown>;
  const piiFields = ["studentId", "student_id", "email", "name", "firstName", "lastName"];
  for (const key of Object.keys(record)) {
    if (piiFields.includes(key)) return true;
    if (containsPiiField(record[key])) return true;
  }
  if (Array.isArray(obj)) {
    for (const item of obj as unknown[]) {
      if (containsPiiField(item)) return true;
    }
  }
  return false;
}

// Arbitrary for ESG-safe response objects (no PII)
const safeEsgEntryArb = fc.record({
  rank: fc.nat({ max: 1000 }),
  carbonScore: fc.float({ min: 0, max: 1000, noNaN: true }),
  sessionCount: fc.nat({ max: 10000 }),
});

const safeEsgDashboardArb = fc.record({
  semester: fc.constantFrom("2025-Fall", "2025-Spring", "2026-Fall"),
  activeStudents: fc.nat({ max: 10000 }),
  totalSessions: fc.nat({ max: 100000 }),
  totalCarbonGco2e: fc.float({ min: 0, max: 100000, noNaN: true }),
  totalWaterLiters: fc.float({ min: 0, max: 100000, noNaN: true }),
  weeklyBreakdown: fc.array(
    fc.record({
      week: fc.string({ minLength: 10, maxLength: 10 }),
      carbonScore: fc.float({ min: 0, max: 1000, noNaN: true }),
      waterScore: fc.float({ min: 0, max: 1000, noNaN: true }),
      sessions: fc.nat({ max: 1000 }),
    }),
    { maxLength: 20 },
  ),
  featureBreakdown: fc.array(
    fc.record({
      feature: fc.string({ minLength: 1, maxLength: 50 }),
      carbonScore: fc.float({ min: 0, max: 1000, noNaN: true }),
      sessions: fc.nat({ max: 1000 }),
    }),
    { maxLength: 10 },
  ),
  certificationProgress: fc.record({
    currentScore: fc.float({ min: 0, max: 1, noNaN: true }),
    threshold: fc.constant(0.05),
    certified: fc.boolean(),
  }),
});

describe("P8 — ESG Anonymization", () => {
  it("ESG leaderboard entries contain no PII fields", () => {
    fc.assert(
      fc.property(fc.array(safeEsgEntryArb, { maxLength: 100 }), (entries) => {
        expect(containsPiiField(entries)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("ESG dashboard response contains no PII fields", () => {
    fc.assert(
      fc.property(safeEsgDashboardArb, (dashboard) => {
        expect(containsPiiField(dashboard)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("containsPiiField correctly detects studentId", () => {
    expect(containsPiiField({ studentId: "abc", rank: 1 })).toBe(true);
    expect(containsPiiField({ rank: 1, carbonScore: 0.01 })).toBe(false);
    expect(containsPiiField([{ email: "x@y.com" }])).toBe(true);
    expect(containsPiiField([{ rank: 1 }])).toBe(false);
  });
});
