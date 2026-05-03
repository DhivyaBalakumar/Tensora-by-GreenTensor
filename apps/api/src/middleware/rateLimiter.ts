import rateLimit from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";

import { env } from "../config/env.js";
import { getRedisClient } from "../lib/redis.js";

/**
 * Default rate limiter: 100 requests per minute per IP.
 * Backed by Redis so limits are shared across API instances.
 */
export function createRateLimiter(options?: {
  windowMs?: number;
  max?: number;
  keyPrefix?: string;
}) {
  const windowMs = options?.windowMs ?? env.RATE_LIMIT_WINDOW_MS;
  const max = options?.max ?? env.RATE_LIMIT_MAX_REQUESTS;
  const keyPrefix = options?.keyPrefix ?? "rl:global";

  return rateLimit({
    windowMs,
    max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    store: new RedisStore({
      sendCommand: (...args: string[]) => getRedisClient().call(...args) as Promise<unknown>,
      prefix: keyPrefix,
    }),
    handler(_req, res) {
      res.status(429).json({
        error: {
          code: "RATE_LIMIT_EXCEEDED",
          message: "Too many requests. Please slow down and try again later.",
        },
      });
    },
    skip(req) {
      // Skip rate limiting for health checks
      return req.path === "/health" || req.path === "/api/v1/health";
    },
  });
}

/** Stricter limiter for auth endpoints (20 req/min). */
export const authRateLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  keyPrefix: "rl:auth",
});

/** Default API rate limiter. */
export const defaultRateLimiter = createRateLimiter();
