/**
 * Sustainability Tracker Service
 *
 * Responsibilities:
 *   - Record sustainability sessions (carbon + water scores)
 *   - Fetch real-time grid carbon intensity (Electricity Maps API, Redis-cached)
 *   - Aggregate dashboard data (session / week / semester)
 *   - Generate weekly sustainability reports
 *   - Enable / disable Green Study Mode
 *   - Check and award sustainability badges
 *   - Process carbon offset purchases (stub provider)
 */

import { randomUUID } from "crypto";

import { env } from "../config/env.js";
import { query } from "../lib/database.js";
import { logger } from "../lib/logger.js";
import { getRedisClient } from "../lib/redis.js";
import {
  computeCarbonScore,
  computeWaterScore,
  getCurrentSemester,
} from "../lib/sustainabilityFormulas.js";
import { AppError } from "../middleware/errorHandler.js";

// ─────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────

const GRID_CACHE_TTL_SECONDS = 15 * 60; // 15 minutes
const FALLBACK_GRID_INTENSITY = 200;     // gCO2e/kWh
const GREEN_MODE_CARBON_REDUCTION = 0.15; // 15% reduction estimate when green mode active (23.6)

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface GridIntensityResult {
  intensity: number;
  isLive: boolean;
  zone: string;
}

export interface RecordSessionResult {
  carbonScore: number;
  waterScore: number;
  gridIntensity: number;
  greenMode: boolean;
  greenModeSavings?: number; // % reduction vs standard mode
}

export interface DashboardResult {
  session: {
    carbonScore: number;
    waterScore: number;
    tokensUsed: number;
    recordedAt: string | null;
  };
  week: {
    carbonScore: number;
    waterScore: number;
    tokensUsed: number;
    sessionCount: number;
  };
  semester: {
    carbonScore: number;
    waterScore: number;
    tokensUsed: number;
    sessionCount: number;
  };
  gridIntensity: number;
  greenMode: boolean;
  greenModeSavings?: number;
  greenModeReduction?: number; // estimated % reduction vs standard mode (23.6)
  badges: BadgeRow[];
}

export interface WeeklyReportResult {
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
  featuresBreakdown: Array<{
    feature: string;
    sessionCount: number;
    carbonScore: number;
  }>;
  carbonTrend: number; // % change vs prior week (negative = improvement)
}

export interface BadgeRow {
  id: string;
  badge_type: string;
  semester: string;
  awarded_at: string;
}

export interface OffsetResult {
  certificateRef: string;
  amountGco2e: number;
  costUsd: number;
  provider: string;
}

// ─────────────────────────────────────────────
// Grid Carbon Intensity
// ─────────────────────────────────────────────

/**
 * Fetch current grid carbon intensity.
 * - Checks Redis cache first (TTL: 15 min)
 * - Falls back to Electricity Maps API if cache miss
 * - Falls back to 200 gCO2e/kWh if API key not set or request fails
 */
export async function getGridIntensity(
  regionCode?: string,
): Promise<GridIntensityResult> {
  const zone = regionCode ?? env.ELECTRICITY_MAPS_ZONE;
  const cacheKey = `grid:intensity:${zone}`;

  // Check Redis cache
  try {
    const redis = getRedisClient();
    const cached = await redis.get(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as { intensity: number; isLive: boolean };
      logger.debug({ zone, intensity: parsed.intensity }, "Grid intensity from cache");
      return { intensity: parsed.intensity, isLive: parsed.isLive, zone };
    }
  } catch (err) {
    logger.warn({ err }, "Redis cache read failed for grid intensity");
  }

  // Fetch from Electricity Maps API
  if (!env.ELECTRICITY_MAPS_API_KEY) {
    logger.debug("ELECTRICITY_MAPS_API_KEY not set — using fallback grid intensity");
    return { intensity: FALLBACK_GRID_INTENSITY, isLive: false, zone };
  }

  try {
    const url = `https://api.electricitymap.org/v3/carbon-intensity/latest?zone=${encodeURIComponent(zone)}`;
    const response = await fetch(url, {
      headers: { "auth-token": env.ELECTRICITY_MAPS_API_KEY },
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      logger.warn(
        { status: response.status, zone },
        "Electricity Maps API returned non-OK status — using fallback",
      );
      return { intensity: FALLBACK_GRID_INTENSITY, isLive: false, zone };
    }

    const data = (await response.json()) as { carbonIntensity?: number };
    const intensity = data.carbonIntensity ?? FALLBACK_GRID_INTENSITY;

    // Cache the result
    try {
      const redis = getRedisClient();
      await redis.setex(cacheKey, GRID_CACHE_TTL_SECONDS, JSON.stringify({ intensity, isLive: true }));
    } catch (err) {
      logger.warn({ err }, "Redis cache write failed for grid intensity");
    }

    logger.info({ zone, intensity }, "Grid intensity fetched from Electricity Maps API");
    return { intensity, isLive: true, zone };
  } catch (err) {
    logger.warn({ err, zone }, "Electricity Maps API request failed — using fallback");
    return { intensity: FALLBACK_GRID_INTENSITY, isLive: false, zone };
  }
}

// ─────────────────────────────────────────────
// Record Session
// ─────────────────────────────────────────────

/**
 * Record a sustainability session after an AI feature invocation.
 *
 * When greenMode=true, applies a 20% reduction to the computed carbon_score
 * to reflect batch optimization savings (task 23.5).
 */
export async function recordSession(
  studentId: string,
  tokensUsed: number,
  featuresUsed: string[],
  sessionId?: string,
  greenMode?: boolean,
): Promise<RecordSessionResult> {
  // 1. Fetch grid intensity
  const { intensity: gridIntensity } = await getGridIntensity();

  // 2. Compute scores
  const rawCarbonScore = computeCarbonScore(
    tokensUsed,
    gridIntensity,
    env.ENERGY_PER_TOKEN_KWH,
    env.PUE_FACTOR,
  );
  const waterScore = computeWaterScore(
    tokensUsed,
    env.ENERGY_PER_TOKEN_KWH,
    env.WATER_USAGE_EFFICIENCY,
  );

  // 3. Apply green mode reduction (23.5)
  const isGreenMode = greenMode ?? false;
  const carbonScore = isGreenMode
    ? rawCarbonScore * (1 - GREEN_MODE_CARBON_REDUCTION)
    : rawCarbonScore;

  const greenModeSavings = isGreenMode ? GREEN_MODE_CARBON_REDUCTION * 100 : undefined;

  // 4. Insert into sustainability_sessions
  await query(
    `INSERT INTO sustainability_sessions
       (student_id, session_id, features_used, tokens_used, carbon_score, water_score, grid_intensity, green_mode)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      studentId,
      sessionId ?? null,
      featuresUsed,
      tokensUsed,
      carbonScore,
      waterScore,
      gridIntensity,
      isGreenMode,
    ],
  );

  logger.info(
    { studentId, tokensUsed, carbonScore, waterScore, gridIntensity, greenMode: isGreenMode },
    "Sustainability session recorded",
  );

  // 5. Check and award badges (async, non-blocking)
  checkAndAwardBadges(studentId).catch((err) => {
    logger.warn({ err, studentId }, "Badge check failed (non-blocking)");
  });

  return {
    carbonScore,
    waterScore,
    gridIntensity,
    greenMode: isGreenMode,
    ...(isGreenMode ? { greenModeSavings: GREEN_MODE_CARBON_REDUCTION * 100 } : {}),
  };
}

// ─────────────────────────────────────────────
// Dashboard
// ─────────────────────────────────────────────

interface AggRow {
  carbon_score: string;
  water_score: string;
  tokens_used: string;
  session_count: string;
}

interface LastSessionRow {
  carbon_score: string;
  water_score: string;
  tokens_used: string;
  recorded_at: string;
}

interface StudentRow {
  green_mode: boolean;
}

/**
 * Get the sustainability dashboard for a student.
 * Aggregates: last session, current week, current semester.
 */
export async function getDashboard(studentId: string): Promise<DashboardResult> {
  // Last session
  const lastSessionRows = await query<LastSessionRow>(
    `SELECT carbon_score, water_score, tokens_used, recorded_at
     FROM sustainability_sessions
     WHERE student_id = $1
     ORDER BY recorded_at DESC
     LIMIT 1`,
    [studentId],
  );

  const lastSession = lastSessionRows[0];

  // Current week aggregate
  const weekRows = await query<AggRow>(
    `SELECT
       COALESCE(SUM(carbon_score), 0) AS carbon_score,
       COALESCE(SUM(water_score), 0)  AS water_score,
       COALESCE(SUM(tokens_used), 0)  AS tokens_used,
       COUNT(*)                        AS session_count
     FROM sustainability_sessions
     WHERE student_id = $1
       AND recorded_at >= date_trunc('week', now())`,
    [studentId],
  );

  // Current semester aggregate (approximate: current year + semester months)
  const semester = getCurrentSemester();
  const semesterRows = await query<AggRow>(
    `SELECT
       COALESCE(SUM(carbon_score), 0) AS carbon_score,
       COALESCE(SUM(water_score), 0)  AS water_score,
       COALESCE(SUM(tokens_used), 0)  AS tokens_used,
       COUNT(*)                        AS session_count
     FROM sustainability_sessions
     WHERE student_id = $1
       AND recorded_at >= $2`,
    [studentId, semesterStartDate(semester)],
  );

  // Student green_mode flag
  const studentRows = await query<StudentRow>(
    "SELECT green_mode FROM students WHERE id = $1",
    [studentId],
  );
  const isGreenMode = studentRows[0]?.green_mode ?? false;

  // Grid intensity
  const { intensity: gridIntensity } = await getGridIntensity();

  // Badges for current semester
  const badges = await query<BadgeRow>(
    `SELECT id, badge_type, semester, awarded_at
     FROM sustainability_badges
     WHERE student_id = $1 AND semester = $2
     ORDER BY awarded_at DESC`,
    [studentId, semester],
  );

  const weekData = weekRows[0]!;
  const semesterData = semesterRows[0]!;

  return {
    session: {
      carbonScore: lastSession ? parseFloat(lastSession.carbon_score) : 0,
      waterScore: lastSession ? parseFloat(lastSession.water_score) : 0,
      tokensUsed: lastSession ? parseInt(lastSession.tokens_used, 10) : 0,
      recordedAt: lastSession?.recorded_at ?? null,
    },
    week: {
      carbonScore: parseFloat(weekData.carbon_score),
      waterScore: parseFloat(weekData.water_score),
      tokensUsed: parseInt(weekData.tokens_used, 10),
      sessionCount: parseInt(weekData.session_count, 10),
    },
    semester: {
      carbonScore: parseFloat(semesterData.carbon_score),
      waterScore: parseFloat(semesterData.water_score),
      tokensUsed: parseInt(semesterData.tokens_used, 10),
      sessionCount: parseInt(semesterData.session_count, 10),
    },
    gridIntensity,
    greenMode: isGreenMode,
    ...(isGreenMode ? {
      greenModeSavings: GREEN_MODE_CARBON_REDUCTION * 100,
      greenModeReduction: GREEN_MODE_CARBON_REDUCTION * 100,
    } : {}),
    badges,
  };
}

// ─────────────────────────────────────────────
// Weekly Report
// ─────────────────────────────────────────────

interface FeatureBreakdownRow {
  feature: string;
  session_count: string;
  carbon_score: string;
}

/**
 * Generate a weekly sustainability report comparing current vs prior 7 days.
 */
export async function getWeeklyReport(studentId: string): Promise<WeeklyReportResult> {
  const now = new Date();
  const currentWeekStart = new Date(now);
  currentWeekStart.setDate(now.getDate() - 7);
  const priorWeekStart = new Date(now);
  priorWeekStart.setDate(now.getDate() - 14);

  // Current week
  const currentRows = await query<AggRow>(
    `SELECT
       COALESCE(SUM(carbon_score), 0) AS carbon_score,
       COALESCE(SUM(water_score), 0)  AS water_score,
       COALESCE(SUM(tokens_used), 0)  AS tokens_used,
       COUNT(*)                        AS session_count
     FROM sustainability_sessions
     WHERE student_id = $1
       AND recorded_at >= $2
       AND recorded_at < $3`,
    [studentId, currentWeekStart.toISOString(), now.toISOString()],
  );

  // Prior week
  const priorRows = await query<AggRow>(
    `SELECT
       COALESCE(SUM(carbon_score), 0) AS carbon_score,
       COALESCE(SUM(water_score), 0)  AS water_score,
       COALESCE(SUM(tokens_used), 0)  AS tokens_used,
       COUNT(*)                        AS session_count
     FROM sustainability_sessions
     WHERE student_id = $1
       AND recorded_at >= $2
       AND recorded_at < $3`,
    [studentId, priorWeekStart.toISOString(), currentWeekStart.toISOString()],
  );

  // Features breakdown for current week (unnest features_used array)
  const featureRows = await query<FeatureBreakdownRow>(
    `SELECT
       feature,
       COUNT(*)                        AS session_count,
       COALESCE(SUM(carbon_score), 0) AS carbon_score
     FROM sustainability_sessions,
          LATERAL unnest(features_used) AS feature
     WHERE student_id = $1
       AND recorded_at >= $2
       AND recorded_at < $3
     GROUP BY feature
     ORDER BY carbon_score DESC`,
    [studentId, currentWeekStart.toISOString(), now.toISOString()],
  );

  const currentWeekData = currentRows[0]!;
  const priorWeekData = priorRows[0]!;

  const currentCarbon = parseFloat(currentWeekData.carbon_score);
  const priorCarbon = parseFloat(priorWeekData.carbon_score);

  const carbonTrend =
    priorCarbon > 0
      ? ((currentCarbon - priorCarbon) / priorCarbon) * 100
      : 0;

  return {
    currentWeek: {
      carbonScore: currentCarbon,
      waterScore: parseFloat(currentWeekData.water_score),
      tokensUsed: parseInt(currentWeekData.tokens_used, 10),
      sessionCount: parseInt(currentWeekData.session_count, 10),
      startDate: currentWeekStart.toISOString().slice(0, 10),
      endDate: now.toISOString().slice(0, 10),
    },
    priorWeek: {
      carbonScore: priorCarbon,
      waterScore: parseFloat(priorWeekData.water_score),
      tokensUsed: parseInt(priorWeekData.tokens_used, 10),
      sessionCount: parseInt(priorWeekData.session_count, 10),
      startDate: priorWeekStart.toISOString().slice(0, 10),
      endDate: currentWeekStart.toISOString().slice(0, 10),
    },
    featuresBreakdown: featureRows.map((r) => ({
      feature: r.feature,
      sessionCount: parseInt(r.session_count, 10),
      carbonScore: parseFloat(r.carbon_score),
    })),
    carbonTrend,
  };
}

// ─────────────────────────────────────────────
// Green Study Mode toggle
// ─────────────────────────────────────────────

/**
 * Enable or disable Green Study Mode for a student.
 */
export async function enableGreenMode(
  studentId: string,
  enabled: boolean,
): Promise<{ greenMode: boolean }> {
  const rows = await query<{ green_mode: boolean }>(
    "UPDATE students SET green_mode = $1 WHERE id = $2 RETURNING green_mode",
    [enabled, studentId],
  );

  if (rows.length === 0) {
    throw new AppError(404, "STUDENT_NOT_FOUND", "Student not found");
  }

  logger.info({ studentId, greenMode: enabled }, "Green Study Mode updated");
  return { greenMode: rows[0]!.green_mode };
}

// ─────────────────────────────────────────────
// Badge award logic
// ─────────────────────────────────────────────

/**
 * Check and award sustainability badges for a student.
 *
 * Badges:
 *   - "carbon_conscious_learner": avg carbon_score per session this semester < 0.05 gCO2e AND >= 5 sessions
 *   - "green_study_streak": 7+ consecutive sessions where grid_intensity < GREEN_STUDY_GRID_THRESHOLD
 */
export async function checkAndAwardBadges(studentId: string): Promise<BadgeRow[]> {
  const semester = getCurrentSemester();
  const semesterStart = semesterStartDate(semester);
  const newBadges: BadgeRow[] = [];

  // ── Carbon Conscious Learner ──
  const ccRows = await query<{ avg_carbon: string; session_count: string }>(
    `SELECT
       AVG(carbon_score) AS avg_carbon,
       COUNT(*)           AS session_count
     FROM sustainability_sessions
     WHERE student_id = $1
       AND recorded_at >= $2`,
    [studentId, semesterStart],
  );

  const ccData = ccRows[0];
  if (ccData) {
    const avgCarbon = parseFloat(ccData.avg_carbon ?? "999");
    const sessionCount = parseInt(ccData.session_count, 10);

    if (avgCarbon < 0.05 && sessionCount >= 5) {
      const awarded = await upsertBadge(studentId, "carbon_conscious_learner", semester);
      if (awarded) newBadges.push(awarded);
    }
  }

  // ── Green Study Streak ──
  const streakRows = await query<{ grid_intensity: string }>(
    `SELECT grid_intensity
     FROM sustainability_sessions
     WHERE student_id = $1
       AND grid_intensity IS NOT NULL
     ORDER BY recorded_at DESC
     LIMIT 7`,
    [studentId],
  );

  if (streakRows.length >= 7) {
    const allLowCarbon = streakRows.every(
      (r) => parseFloat(r.grid_intensity) < env.GREEN_STUDY_GRID_THRESHOLD,
    );

    if (allLowCarbon) {
      const awarded = await upsertBadge(studentId, "green_study_streak", semester);
      if (awarded) newBadges.push(awarded);
    }
  }

  if (newBadges.length > 0) {
    logger.info({ studentId, newBadges: newBadges.map((b) => b.badge_type) }, "Badges awarded");
  }

  return newBadges;
}

async function upsertBadge(
  studentId: string,
  badgeType: string,
  semester: string,
): Promise<BadgeRow | null> {
  const rows = await query<BadgeRow>(
    `INSERT INTO sustainability_badges (student_id, badge_type, semester)
     VALUES ($1, $2, $3)
     ON CONFLICT (student_id, badge_type, semester) DO NOTHING
     RETURNING id, badge_type, semester, awarded_at`,
    [studentId, badgeType, semester],
  );
  return rows[0] ?? null;
}

// ─────────────────────────────────────────────
// Carbon Offset purchase
// ─────────────────────────────────────────────

/**
 * Purchase a carbon offset (stub provider).
 * Generates a fake certificate_ref (UUID), calculates cost, inserts into carbon_offsets.
 */
export async function purchaseOffset(
  studentId: string,
  amountGco2e: number,
): Promise<OffsetResult> {
  if (amountGco2e <= 0) {
    throw new AppError(400, "INVALID_AMOUNT", "amountGco2e must be greater than 0");
  }

  const certificateRef = `GTC-${randomUUID().toUpperCase()}`;
  const provider = "GreenTensor Carbon Credits";
  // Convert g → kg then multiply by cost per kg
  const costUsd = (amountGco2e / 1000) * env.CARBON_OFFSET_COST_PER_KG;

  await query(
    `INSERT INTO carbon_offsets (student_id, amount_gco2e, cost_usd, certificate_ref, provider)
     VALUES ($1, $2, $3, $4, $5)`,
    [studentId, amountGco2e, costUsd, certificateRef, provider],
  );

  logger.info({ studentId, amountGco2e, costUsd, certificateRef }, "Carbon offset purchased");

  return { certificateRef, amountGco2e, costUsd, provider };
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

/**
 * Return the approximate start date of a semester string like "2025-Fall".
 */
function semesterStartDate(semester: string): string {
  const [yearStr, term] = semester.split("-");
  const year = parseInt(yearStr ?? "2025", 10);

  switch (term) {
    case "Spring":
      return `${year}-01-01`;
    case "Summer":
      return `${year}-06-01`;
    case "Fall":
    default:
      return `${year}-08-01`;
  }
}

// ─────────────────────────────────────────────
// Deferred job status (23.4)
// ─────────────────────────────────────────────

export interface DeferredJob {
  jobId: string;
  jobName: string;
  enqueuedAt: string;
  estimatedProcessingWindow: string;
}

export interface DeferralStatusResult {
  deferredJobs: DeferredJob[];
}

/**
 * Check Redis for any deferred jobs for this student.
 * Returns list of deferred jobs with estimated processing window.
 */
export async function getDeferralStatus(
  studentId: string,
): Promise<DeferralStatusResult> {
  try {
    const redis = getRedisClient();
    const entries = await redis.lrange(`deferred:jobs:${studentId}`, 0, -1);

    const deferredJobs: DeferredJob[] = entries.map((entry) => {
      try {
        const parsed = JSON.parse(entry) as {
          jobId?: string;
          jobName?: string;
          enqueuedAt?: string;
        };
        // Estimated processing window: next low-carbon window (within 30 min)
        const enqueuedAt = parsed.enqueuedAt ?? new Date().toISOString();
        const enqueuedDate = new Date(enqueuedAt);
        const estimatedDate = new Date(enqueuedDate.getTime() + 30 * 60 * 1000);
        return {
          jobId: parsed.jobId ?? "unknown",
          jobName: parsed.jobName ?? "unknown",
          enqueuedAt,
          estimatedProcessingWindow: estimatedDate.toISOString(),
        };
      } catch {
        return {
          jobId: "unknown",
          jobName: "unknown",
          enqueuedAt: new Date().toISOString(),
          estimatedProcessingWindow: new Date().toISOString(),
        };
      }
    });

    return { deferredJobs };
  } catch (err) {
    logger.warn({ err, studentId }, "Failed to fetch deferred job status");
    return { deferredJobs: [] };
  }
}

// ─────────────────────────────────────────────
// Leaderboard (anonymized)
// ─────────────────────────────────────────────

export interface LeaderboardEntry {
  rank: number;
  carbonScore: number; // anonymized — no student identifiers
  sessionCount: number;
}

export interface LeaderboardResult {
  semester: string;
  entries: LeaderboardEntry[];
}

/**
 * Return anonymized ranking of Carbon_Scores among students in an institution.
 * Strips all student identifiers — returns only rank + anonymized score.
 */
export async function getLeaderboard(
  institutionId: string,
): Promise<LeaderboardResult> {
  const semester = getCurrentSemester();
  const semesterStart = semesterStartDate(semester);

  interface LeaderboardRow {
    total_carbon: string;
    session_count: string;
  }

  // Aggregate per student (anonymized — no student_id in output)
  const rows = await query<LeaderboardRow>(
    `SELECT
       COALESCE(SUM(ss.carbon_score), 0) AS total_carbon,
       COUNT(ss.id)                       AS session_count
     FROM sustainability_sessions ss
     JOIN students s ON s.id = ss.student_id
     WHERE s.institution_id = $1
       AND ss.recorded_at >= $2
       AND s.deleted_at IS NULL
     GROUP BY ss.student_id
     ORDER BY total_carbon ASC`,
    [institutionId, semesterStart],
  );

  const entries: LeaderboardEntry[] = rows.map((row, index) => ({
    rank: index + 1,
    carbonScore: parseFloat(row.total_carbon),
    sessionCount: parseInt(row.session_count, 10),
  }));

  return { semester, entries };
}

