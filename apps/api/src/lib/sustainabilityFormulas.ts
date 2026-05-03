/**
 * Sustainability Formulas — pure functions for carbon and water score computation.
 *
 * No DB, no HTTP. All functions are deterministic and side-effect free.
 *
 * Invariants:
 *   P4 — Carbon_Score >= 0 and Water_Usage_Score >= 0 for all valid (non-negative) inputs
 *   P7 — sum(splitCarbonScore(total, n)) ≈ total (within floating-point tolerance)
 */

// ─────────────────────────────────────────────
// Carbon Score
// ─────────────────────────────────────────────

/**
 * Carbon_Score (gCO2e) = tokensUsed × energyPerToken_kWh × gridIntensity_gCO2e_per_kWh × PUE
 *
 * P4 invariant: result >= 0 for all valid inputs (tokensUsed >= 0, gridIntensity >= 0,
 * energyPerTokenKwh >= 0, pueFactor >= 0)
 */
export function computeCarbonScore(
  tokensUsed: number,
  gridIntensity: number,   // gCO2e/kWh
  energyPerTokenKwh: number,
  pueFactor: number,
): number {
  return tokensUsed * energyPerTokenKwh * gridIntensity * pueFactor;
}

// ─────────────────────────────────────────────
// Water Usage Score
// ─────────────────────────────────────────────

/**
 * Water_Usage_Score (liters) = tokensUsed × energyPerToken_kWh × waterUsageEfficiency_liters_per_kWh
 *
 * P4 invariant: result >= 0 for all valid inputs (tokensUsed >= 0, energyPerTokenKwh >= 0,
 * waterUsageEfficiency >= 0)
 */
export function computeWaterScore(
  tokensUsed: number,
  energyPerTokenKwh: number,
  waterUsageEfficiency: number,
): number {
  return tokensUsed * energyPerTokenKwh * waterUsageEfficiency;
}

// ─────────────────────────────────────────────
// Carbon comparison
// ─────────────────────────────────────────────

/**
 * Convert gCO2e to km driven equivalent.
 * Uses 120 gCO2e/km as average passenger vehicle emission factor.
 */
export function carbonToKmEquivalent(carbonScoreGco2e: number): number {
  const KM_EMISSION_FACTOR_GCO2E = 120; // gCO2e per km
  return carbonScoreGco2e / KM_EMISSION_FACTOR_GCO2E;
}

// ─────────────────────────────────────────────
// Offset cost
// ─────────────────────────────────────────────

/**
 * Calculate cost to offset a given carbon score.
 *
 * @param carbonScoreGco2e  Carbon score in gCO2e
 * @param costPerKgCo2e     USD per kg CO2e
 * @returns Cost in USD
 */
export function calculateOffsetCost(
  carbonScoreGco2e: number,
  costPerKgCo2e: number,
): number {
  // Convert gCO2e → kgCO2e (÷ 1000) then multiply by cost per kg
  return (carbonScoreGco2e / 1000) * costPerKgCo2e;
}

// ─────────────────────────────────────────────
// Semester helper
// ─────────────────────────────────────────────

/**
 * Determine current semester string e.g. "2025-Fall".
 * Semesters: Spring = Jan–May, Summer = Jun–Jul, Fall = Aug–Dec
 */
export function getCurrentSemester(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1; // 1-indexed

  let term: string;
  if (month >= 1 && month <= 5) {
    term = "Spring";
  } else if (month >= 6 && month <= 7) {
    term = "Summer";
  } else {
    term = "Fall";
  }

  return `${year}-${term}`;
}

// ─────────────────────────────────────────────
// Carbon score splitting
// ─────────────────────────────────────────────

/**
 * Split carbon score equally among N participants.
 *
 * P7 invariant: sum(splitCarbonScore(totalCarbonScore, participantCount)) ≈ totalCarbonScore
 * (within floating-point tolerance of 0.0001)
 *
 * @param totalCarbonScore   Total carbon score in gCO2e
 * @param participantCount   Number of participants (must be >= 1)
 * @returns Array of per-participant carbon scores
 */
export function splitCarbonScore(
  totalCarbonScore: number,
  participantCount: number,
): number[] {
  if (participantCount <= 0) {
    throw new Error("participantCount must be >= 1");
  }

  const share = totalCarbonScore / participantCount;
  return Array.from({ length: participantCount }, () => share);
}
