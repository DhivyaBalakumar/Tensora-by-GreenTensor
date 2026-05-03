/**
 * Property-Based Tests — Sustainability Invariants
 *
 * **Validates: Requirements P4, P2, P7**
 *
 * P4 — Carbon Score Non-Negativity:
 *   ∀ tokensUsed ≥ 0, gridIntensity ≥ 0: computeCarbonScore(...) >= 0
 *   ∀ tokensUsed ≥ 0: computeWaterScore(...) >= 0
 *
 * P2 — SustainabilityRecord Round-Trip:
 *   ∀ valid SustainabilityRecord: serialize(deserialize(serialize(R))) ≡ serialize(R)
 *   (ignoring serializedAt)
 *
 * P7 — Carbon Score Splitting:
 *   ∀ totalCarbon ≥ 0, participantCount ∈ [1,20]:
 *     sum of N equal shares ≈ totalCarbon (within 0.0001 tolerance)
 *
 * Uses fast-check, 200 iterations each.
 */

import * as fc from "fast-check";
import { describe, it } from "vitest";

import {
  computeCarbonScore,
  computeWaterScore,
  splitCarbonScore,
} from "../sustainabilityFormulas.js";
import {
  serializeSustainabilityRecord,
  deserializeSustainabilityRecord,
} from "../prettyPrinter.js";
import type { SustainabilityRecord } from "../prettyPrinter.js";

// ─────────────────────────────────────────────
// Arbitraries
// ─────────────────────────────────────────────

/** Non-negative integer token count */
const tokensArb = fc.nat({ max: 1_000_000 });

/** Grid intensity: 0–1000 gCO2e/kWh */
const gridIntensityArb = fc.float({ min: Math.fround(0), max: Math.fround(1000), noNaN: true, noDefaultInfinity: true });

/** Energy per token: small positive float */
const energyPerTokenArb = fc.float({ min: Math.fround(0), max: Math.fround(0.001), noNaN: true, noDefaultInfinity: true });

/** PUE factor: 1.0–3.0 */
const pueArb = fc.float({ min: Math.fround(1.0), max: Math.fround(3.0), noNaN: true, noDefaultInfinity: true });

/** Water usage efficiency: 0–5 liters/kWh */
const waterEfficiencyArb = fc.float({ min: Math.fround(0), max: Math.fround(5), noNaN: true, noDefaultInfinity: true });

/** Participant count: 1–20 */
const participantCountArb = fc.integer({ min: 1, max: 20 });

/** Total carbon score: 0–10000 gCO2e */
const totalCarbonArb = fc.float({ min: Math.fround(0), max: Math.fround(10000), noNaN: true, noDefaultInfinity: true });

const uuidArb = fc.uuid();

const isoTimestampArb = fc
  .date({ min: new Date("2020-01-01"), max: new Date("2030-12-31") })
  .map((d) => d.toISOString());

const sustainabilityRecordArb: fc.Arbitrary<SustainabilityRecord> = fc.record({
  sessionId: uuidArb,
  studentId: uuidArb,
  featuresUsed: fc.array(
    fc.constantFrom("rag_query", "flashcard_gen", "summary_gen", "viva_gen"),
    { minLength: 0, maxLength: 5 },
  ),
  tokensUsed: fc.nat({ max: 100_000 }),
  carbonScore: fc.float({ min: Math.fround(0), max: Math.fround(1000), noNaN: true }),
  waterScore: fc.float({ min: Math.fround(0), max: Math.fround(1000), noNaN: true }),
  gridIntensity: fc.oneof(
    fc.constant(null),
    fc.float({ min: Math.fround(0), max: Math.fround(1000), noNaN: true }),
  ),
  greenMode: fc.boolean(),
  recordedAt: isoTimestampArb,
});

// ─────────────────────────────────────────────
// Helper: compare serialized records ignoring serializedAt
// ─────────────────────────────────────────────

function stripTimestamp(json: string): Record<string, unknown> {
  const parsed = JSON.parse(json) as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      const inner = value as Record<string, unknown>;
      const { serializedAt: _ts, ...rest } = inner;
      result[key] = rest;
    } else {
      result[key] = value;
    }
  }
  return result;
}

// ─────────────────────────────────────────────
// P4 — Carbon Score Non-Negativity (26.1)
// ─────────────────────────────────────────────

describe("P4 — Carbon Score Non-Negativity", () => {
  /**
   * **Validates: Requirements P4**
   *
   * ∀ tokensUsed ≥ 0, gridIntensity ≥ 0, energyPerToken ≥ 0, pue ≥ 0:
   *   computeCarbonScore(...) >= 0
   */
  it("computeCarbonScore >= 0 for all non-negative inputs", () => {
    fc.assert(
      fc.property(
        tokensArb,
        gridIntensityArb,
        energyPerTokenArb,
        pueArb,
        (tokensUsed, gridIntensity, energyPerTokenKwh, pueFactor) => {
          const result = computeCarbonScore(
            tokensUsed,
            gridIntensity,
            energyPerTokenKwh,
            pueFactor,
          );
          return result >= 0;
        },
      ),
      { numRuns: 200 },
    );
  });

  /**
   * **Validates: Requirements P4**
   *
   * ∀ tokensUsed ≥ 0, energyPerToken ≥ 0, waterEfficiency ≥ 0:
   *   computeWaterScore(...) >= 0
   */
  it("computeWaterScore >= 0 for all non-negative inputs", () => {
    fc.assert(
      fc.property(
        tokensArb,
        energyPerTokenArb,
        waterEfficiencyArb,
        (tokensUsed, energyPerTokenKwh, waterUsageEfficiency) => {
          const result = computeWaterScore(
            tokensUsed,
            energyPerTokenKwh,
            waterUsageEfficiency,
          );
          return result >= 0;
        },
      ),
      { numRuns: 200 },
    );
  });
});

// ─────────────────────────────────────────────
// P2 — SustainabilityRecord Round-Trip (26.2)
// ─────────────────────────────────────────────

describe("P2 — SustainabilityRecord Round-Trip", () => {
  /**
   * **Validates: Requirements P2**
   *
   * ∀ valid SustainabilityRecord R:
   *   serialize(deserialize(serialize(R))) ≡ serialize(R)
   *   (ignoring serializedAt timestamp)
   */
  it("serialize(deserialize(serialize(R))) ≡ serialize(R) for all valid records", () => {
    fc.assert(
      fc.property(sustainabilityRecordArb, (record) => {
        const first = serializeSustainabilityRecord(record);
        const deserialized = deserializeSustainabilityRecord(first);
        const second = serializeSustainabilityRecord(deserialized);

        const cleanFirst = JSON.stringify(stripTimestamp(first));
        const cleanSecond = JSON.stringify(stripTimestamp(second));

        if (cleanFirst !== cleanSecond) {
          throw new Error(
            `Round-trip mismatch:\nFirst:  ${cleanFirst}\nSecond: ${cleanSecond}`,
          );
        }
        return true;
      }),
      { numRuns: 200 },
    );
  });
});

// ─────────────────────────────────────────────
// P7 — Carbon Score Splitting (26.3)
// ─────────────────────────────────────────────

describe("P7 — Carbon Score Splitting", () => {
  /**
   * **Validates: Requirements P7**
   *
   * ∀ totalCarbon ≥ 0, participantCount ∈ [1,20]:
   *   sum(splitCarbonScore(totalCarbon, participantCount)) ≈ totalCarbon
   *   (within 0.0001 tolerance)
   *
   * Tests the splitting formula: share = totalCarbon / participantCount
   */
  it("sum of N equal shares ≈ totalCarbon (within 0.0001 tolerance)", () => {
    fc.assert(
      fc.property(
        totalCarbonArb,
        participantCountArb,
        (totalCarbon, participantCount) => {
          const shares = splitCarbonScore(totalCarbon, participantCount);

          // Verify correct number of shares
          if (shares.length !== participantCount) return false;

          // Verify sum is within tolerance
          const sum = shares.reduce((acc, s) => acc + s, 0);
          const tolerance = 0.0001;
          return Math.abs(sum - totalCarbon) <= tolerance;
        },
      ),
      { numRuns: 200 },
    );
  });

  /**
   * **Validates: Requirements P7**
   *
   * Each share equals totalCarbon / participantCount (within floating-point tolerance).
   */
  it("each share equals totalCarbon / participantCount", () => {
    fc.assert(
      fc.property(
        totalCarbonArb,
        participantCountArb,
        (totalCarbon, participantCount) => {
          const shares = splitCarbonScore(totalCarbon, participantCount);
          const expectedShare = totalCarbon / participantCount;
          const tolerance = 0.0001;

          return shares.every(
            (share) => Math.abs(share - expectedShare) <= tolerance,
          );
        },
      ),
      { numRuns: 200 },
    );
  });
});
