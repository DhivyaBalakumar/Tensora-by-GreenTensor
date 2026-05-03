/**
 * Confidence Algorithm — pure functions for adaptive test engine.
 *
 * No database calls; all functions are deterministic and side-effect-free.
 */

// ─────────────────────────────────────────────
// updateConfidenceScore
// ─────────────────────────────────────────────

/**
 * Update confidence score based on test performance.
 *
 * Invariant P3:
 *   - correct answers (correctCount == totalCount) → newScore >= oldScore
 *   - incorrect answers (correctCount == 0)        → newScore <= oldScore
 *
 * Formula: newScore = round(oldScore * 0.7 + ratio * 100 * 0.3)
 * Result is clamped to [0, 100].
 */
export function updateConfidenceScore(
  oldScore: number,
  correctCount: number,
  totalCount: number,
): number {
  if (totalCount === 0) return oldScore;
  const ratio = correctCount / totalCount;
  const newScore = Math.round(oldScore * 0.7 + ratio * 100 * 0.3);
  return Math.max(0, Math.min(100, newScore));
}

// ─────────────────────────────────────────────
// sm2
// ─────────────────────────────────────────────

/**
 * SM-2 spaced repetition algorithm.
 *
 * quality: 0–5
 *   0–2 = fail (reset repetitions, interval = 1)
 *   3–5 = pass (increase interval, update ease factor)
 *
 * Returns updated state + nextReviewAt date.
 *
 * Reference: https://www.supermemo.com/en/blog/application-of-a-computer-to-improve-the-results-obtained-in-working-with-the-supermemo-method
 */
export function sm2(
  repetitions: number,
  easeFactor: number,
  intervalDays: number,
  quality: number,
): {
  repetitions: number;
  easeFactor: number;
  intervalDays: number;
  nextReviewAt: Date;
} {
  let newRepetitions: number;
  let newEaseFactor: number;
  let newIntervalDays: number;

  if (quality < 3) {
    // Failed — reset
    newRepetitions = 0;
    newIntervalDays = 1;
    newEaseFactor = easeFactor; // ease factor unchanged on fail
  } else {
    // Passed
    newRepetitions = repetitions + 1;

    if (repetitions === 0) {
      newIntervalDays = 1;
    } else if (repetitions === 1) {
      newIntervalDays = 6;
    } else {
      newIntervalDays = Math.round(intervalDays * easeFactor);
    }

    // Update ease factor: EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
    const q = quality;
    newEaseFactor = easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
    // Clamp ease factor to minimum 1.3
    newEaseFactor = Math.max(1.3, newEaseFactor);
  }

  const nextReviewAt = new Date();
  nextReviewAt.setDate(nextReviewAt.getDate() + newIntervalDays);
  // Normalize to start of day
  nextReviewAt.setHours(0, 0, 0, 0);

  return {
    repetitions: newRepetitions,
    easeFactor: newEaseFactor,
    intervalDays: newIntervalDays,
    nextReviewAt,
  };
}

// ─────────────────────────────────────────────
// targetDifficulty
// ─────────────────────────────────────────────

/**
 * Determine target question difficulty based on confidence score.
 *
 * score > 80  → difficulty 4–5 (hard)
 * score < 60  → difficulty 1–2 (easy)
 * else        → difficulty 2–4 (medium)
 *
 * Always returns an integer between 1 and 5 inclusive.
 * Uses the midpoint of the range for determinism.
 */
export function targetDifficulty(confidenceScore: number): number {
  if (confidenceScore > 80) {
    // Range 4–5, pick 4 or 5 based on score
    return confidenceScore >= 90 ? 5 : 4;
  } else if (confidenceScore < 60) {
    // Range 1–2, pick 1 or 2 based on score
    return confidenceScore <= 30 ? 1 : 2;
  } else {
    // Range 2–4, pick based on score
    if (confidenceScore < 67) return 2;
    if (confidenceScore < 74) return 3;
    return 4;
  }
}

// ─────────────────────────────────────────────
// isWeakTopic
// ─────────────────────────────────────────────

/**
 * Returns true if the confidence score is below 60 (weak topic threshold).
 */
export function isWeakTopic(score: number): boolean {
  return score < 60;
}
