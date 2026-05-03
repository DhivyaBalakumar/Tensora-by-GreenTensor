/**
 * Property-Based Tests — Confidence Algorithm invariants
 *
 * **Validates: Requirements P3**
 *
 * P3 — Confidence Score Monotonicity:
 *   - All correct answers → newScore >= oldScore
 *   - All incorrect answers → newScore <= oldScore
 *   - Result always in [0, 100]
 *
 * Additional properties:
 *   - SM-2 pass: intervalDays >= currentIntervalDays (when repetitions > 1)
 *   - SM-2 fail: intervalDays == 1
 *   - targetDifficulty always in [1, 5]
 *
 * Uses fast-check, 200 iterations each.
 */

import * as fc from "fast-check";
import { describe, it } from "vitest";

import {
  updateConfidenceScore,
  sm2,
  targetDifficulty,
} from "../confidenceAlgorithm.js";

// ─────────────────────────────────────────────
// Arbitraries
// ─────────────────────────────────────────────

const scoreArb = fc.integer({ min: 0, max: 100 });
const totalCountArb = fc.integer({ min: 1, max: 30 });
const qualityPassArb = fc.integer({ min: 3, max: 5 });
const qualityFailArb = fc.integer({ min: 0, max: 2 });
const repetitionsArb = fc.integer({ min: 0, max: 50 });
const easeFactorArb = fc.float({ min: Math.fround(1.3), max: Math.fround(4.0), noNaN: true });
const intervalDaysArb = fc.integer({ min: 1, max: 365 });

// ─────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────

describe("Confidence Algorithm — P3 Invariants", () => {
  /**
   * **Validates: Requirements P3**
   *
   * Test 1: All correct answers → newScore >= oldScore
   * For any oldScore in [0,100] and totalCount in [1,30],
   * updateConfidenceScore(oldScore, totalCount, totalCount) >= oldScore
   */
  it("P3 correct: all correct answers → newScore >= oldScore", () => {
    fc.assert(
      fc.property(scoreArb, totalCountArb, (oldScore, totalCount) => {
        const newScore = updateConfidenceScore(oldScore, totalCount, totalCount);
        return newScore >= oldScore;
      }),
      { numRuns: 200 },
    );
  });

  /**
   * **Validates: Requirements P3**
   *
   * Test 2: All incorrect answers → newScore <= oldScore
   * For any oldScore in [0,100] and totalCount in [1,30],
   * updateConfidenceScore(oldScore, 0, totalCount) <= oldScore
   */
  it("P3 incorrect: all wrong answers → newScore <= oldScore", () => {
    fc.assert(
      fc.property(scoreArb, totalCountArb, (oldScore, totalCount) => {
        const newScore = updateConfidenceScore(oldScore, 0, totalCount);
        return newScore <= oldScore;
      }),
      { numRuns: 200 },
    );
  });

  /**
   * **Validates: Requirements P3**
   *
   * Test 3: Result always in [0, 100]
   * For any inputs, updateConfidenceScore result is in [0, 100]
   */
  it("bounds: result always in [0, 100]", () => {
    fc.assert(
      fc.property(
        scoreArb,
        fc.integer({ min: 0, max: 30 }),
        totalCountArb,
        (oldScore, correctCount, totalCount) => {
          const safeCorrect = Math.min(correctCount, totalCount);
          const result = updateConfidenceScore(oldScore, safeCorrect, totalCount);
          return result >= 0 && result <= 100;
        },
      ),
      { numRuns: 200 },
    );
  });

  /**
   * **Validates: Requirements P3**
   *
   * Test 4: SM-2 pass — intervalDays >= currentIntervalDays (when repetitions > 1)
   * For quality in [3,5] and repetitions > 1,
   * sm2(...).intervalDays >= currentIntervalDays
   */
  it("SM-2 pass: intervalDays >= currentIntervalDays when repetitions > 1", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 50 }),
        easeFactorArb,
        intervalDaysArb,
        qualityPassArb,
        (repetitions, easeFactor, intervalDays, quality) => {
          const result = sm2(repetitions, easeFactor, intervalDays, quality);
          return result.intervalDays >= intervalDays;
        },
      ),
      { numRuns: 200 },
    );
  });

  /**
   * **Validates: Requirements P3**
   *
   * Test 5: SM-2 fail — intervalDays == 1
   * For quality in [0,2], sm2(...).intervalDays == 1
   */
  it("SM-2 fail: intervalDays == 1 for quality < 3", () => {
    fc.assert(
      fc.property(
        repetitionsArb,
        easeFactorArb,
        intervalDaysArb,
        qualityFailArb,
        (repetitions, easeFactor, intervalDays, quality) => {
          const result = sm2(repetitions, easeFactor, intervalDays, quality);
          return result.intervalDays === 1;
        },
      ),
      { numRuns: 200 },
    );
  });

  /**
   * **Validates: Requirements P3**
   *
   * Test 6: targetDifficulty always in [1, 5]
   * For any score in [0,100], targetDifficulty(score) is in [1, 5]
   */
  it("targetDifficulty bounds: result always in [1, 5]", () => {
    fc.assert(
      fc.property(scoreArb, (score) => {
        const difficulty = targetDifficulty(score);
        return difficulty >= 1 && difficulty <= 5;
      }),
      { numRuns: 200 },
    );
  });
});
