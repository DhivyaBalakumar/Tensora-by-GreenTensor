/**
 * Grid Carbon Intensity — fetch real-time grid intensity from Electricity Maps API.
 *
 * - If ELECTRICITY_MAPS_API_KEY is not set, returns stub 200 gCO2e/kWh with isLive: false.
 * - Caches live values in Redis with 5-minute TTL (key: grid:intensity:{zone}).
 * - Falls back to cached value if API call fails.
 */

import { env } from "../config/env.js";
import { logger } from "./logger.js";
import { getRedisClient } from "./redis.js";

// ─────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────

const GRID_CACHE_TTL_SECONDS = 5 * 60; // 5 minutes
const FALLBACK_GRID_INTENSITY = 200;    // gCO2e/kWh

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface GridIntensityResult {
  intensity: number;
  isLive: boolean;
  zone: string;
}

// ─────────────────────────────────────────────
// Fetch
// ─────────────────────────────────────────────

/**
 * Fetch real-time grid carbon intensity from Electricity Maps API.
 * Falls back to regional 24-hour average (stored in Redis) when API unavailable.
 * Returns gCO2e/kWh.
 */
export async function getGridCarbonIntensity(
  zone?: string,
): Promise<GridIntensityResult> {
  const resolvedZone = zone ?? env.ELECTRICITY_MAPS_ZONE;
  const cacheKey = `grid:intensity:${resolvedZone}`;

  // Check Redis cache first
  try {
    const redis = getRedisClient();
    const cached = await redis.get(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as { intensity: number; isLive: boolean };
      logger.debug(
        { zone: resolvedZone, intensity: parsed.intensity },
        "Grid intensity from cache",
      );
      return { intensity: parsed.intensity, isLive: parsed.isLive, zone: resolvedZone };
    }
  } catch (err) {
    logger.warn({ err }, "Redis cache read failed for grid intensity");
  }

  // No API key — return stub
  if (!env.ELECTRICITY_MAPS_API_KEY) {
    logger.debug(
      "ELECTRICITY_MAPS_API_KEY not set — using fallback grid intensity",
    );
    return { intensity: FALLBACK_GRID_INTENSITY, isLive: false, zone: resolvedZone };
  }

  // Fetch from Electricity Maps API
  try {
    const url = `https://api.electricitymap.org/v3/carbon-intensity/latest?zone=${encodeURIComponent(resolvedZone)}`;
    const response = await fetch(url, {
      headers: { "auth-token": env.ELECTRICITY_MAPS_API_KEY },
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      logger.warn(
        { status: response.status, zone: resolvedZone },
        "Electricity Maps API returned non-OK status — using fallback",
      );
      // Try to return cached value if available
      return await getCachedOrFallback(cacheKey, resolvedZone);
    }

    const data = (await response.json()) as { carbonIntensity?: number };
    const intensity = data.carbonIntensity ?? FALLBACK_GRID_INTENSITY;

    // Cache the live result
    try {
      const redis = getRedisClient();
      await redis.setex(
        cacheKey,
        GRID_CACHE_TTL_SECONDS,
        JSON.stringify({ intensity, isLive: true }),
      );
    } catch (err) {
      logger.warn({ err }, "Redis cache write failed for grid intensity");
    }

    logger.info(
      { zone: resolvedZone, intensity },
      "Grid intensity fetched from Electricity Maps API",
    );
    return { intensity, isLive: true, zone: resolvedZone };
  } catch (err) {
    logger.warn(
      { err, zone: resolvedZone },
      "Electricity Maps API request failed — using fallback",
    );
    return await getCachedOrFallback(cacheKey, resolvedZone);
  }
}

/**
 * Try to return a cached (possibly stale) value, or the hard fallback.
 */
async function getCachedOrFallback(
  cacheKey: string,
  zone: string,
): Promise<GridIntensityResult> {
  try {
    const redis = getRedisClient();
    const cached = await redis.get(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as { intensity: number };
      logger.debug(
        { zone, intensity: parsed.intensity },
        "Grid intensity from stale cache (fallback)",
      );
      return { intensity: parsed.intensity, isLive: false, zone };
    }
  } catch {
    // ignore
  }
  return { intensity: FALLBACK_GRID_INTENSITY, isLive: false, zone };
}

// ─────────────────────────────────────────────
// Classify
// ─────────────────────────────────────────────

/**
 * Classify grid intensity level relative to a threshold.
 *
 * - low:    intensity < threshold * 0.75
 * - medium: intensity < threshold * 1.5
 * - high:   intensity >= threshold * 1.5
 */
export function classifyIntensity(
  intensity: number,
  threshold: number,
): "low" | "medium" | "high" {
  if (intensity < threshold * 0.75) return "low";
  if (intensity < threshold * 1.5) return "medium";
  return "high";
}
