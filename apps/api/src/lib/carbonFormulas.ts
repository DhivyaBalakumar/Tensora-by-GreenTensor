/**
 * Carbon Formulas — pure functions for carbon and water score computation.
 *
 * No DB, no HTTP. All functions are deterministic and side-effect free.
 *
 * Re-exports the canonical implementations from sustainabilityFormulas.ts
 * and adds the carbonToKmDriven alias required by the spec.
 *
 * Invariants:
 *   P4 — Carbon_Score >= 0 and Water_Usage_Score >= 0 for all valid (non-negative) inputs
 *   P7 — sum(splitCarbonScore(total, n)) ≈ total (within floating-point tolerance)
 */

export {
  computeCarbonScore,
  computeWaterScore,
  getCurrentSemester,
  splitCarbonScore,
} from "./sustainabilityFormulas.js";

/**
 * Carbon comparison: convert gCO2e to km driven.
 * Passenger car emission factor = 120 gCO2e/km.
 */
export function carbonToKmDriven(carbonGco2e: number): number {
  const KM_EMISSION_FACTOR_GCO2E = 120; // gCO2e per km
  return carbonGco2e / KM_EMISSION_FACTOR_GCO2E;
}
