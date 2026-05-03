/**
 * Token Service — JWT issuance, verification, and Redis-backed blacklisting.
 */

import jwt from "jsonwebtoken";

import { env } from "../config/env.js";
import type { JwtPayload } from "../middleware/auth.js";
import { getRedisClient } from "../lib/redis.js";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: JwtPayload["role"];
}

export interface RefreshTokenPayload {
  sub: string;
  email: string;
  role: JwtPayload["role"];
  /** Unique token ID used for blacklisting */
  jti: string;
}

// ─────────────────────────────────────────────
// Issue tokens
// ─────────────────────────────────────────────

/**
 * Issue a short-lived access token (15 min by default).
 */
export function issueAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
  } as jwt.SignOptions);
}

/**
 * Issue a long-lived refresh token (7 days by default).
 * Includes a unique `jti` claim for blacklisting.
 */
export function issueRefreshToken(payload: RefreshTokenPayload): string {
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN,
  } as jwt.SignOptions);
}

// ─────────────────────────────────────────────
// Verify tokens
// ─────────────────────────────────────────────

/**
 * Verify and decode an access token.
 * Throws jwt.JsonWebTokenError or jwt.TokenExpiredError on failure.
 */
export function verifyAccessToken(token: string): JwtPayload {
  return jwt.verify(token, env.JWT_ACCESS_SECRET) as JwtPayload;
}

/**
 * Verify and decode a refresh token.
 * Throws jwt.JsonWebTokenError or jwt.TokenExpiredError on failure.
 */
export function verifyRefreshToken(token: string): RefreshTokenPayload & JwtPayload {
  return jwt.verify(token, env.JWT_REFRESH_SECRET) as RefreshTokenPayload & JwtPayload;
}

// ─────────────────────────────────────────────
// Blacklist (Redis)
// ─────────────────────────────────────────────

const BLACKLIST_PREFIX = "token:blacklist:";

/**
 * Add a token (by its raw string) to the Redis blacklist with a TTL.
 */
export async function blacklistToken(token: string, ttlSeconds: number): Promise<void> {
  const redis = getRedisClient();
  await redis.set(`${BLACKLIST_PREFIX}${token}`, "1", "EX", ttlSeconds);
}

/**
 * Check whether a token is in the Redis blacklist.
 */
export async function isBlacklisted(token: string): Promise<boolean> {
  const redis = getRedisClient();
  const value = await redis.get(`${BLACKLIST_PREFIX}${token}`);
  return value !== null;
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

/**
 * Parse the expiry of a JWT string without verifying the signature.
 * Returns the remaining TTL in seconds (0 if already expired).
 */
export function getRemainingTtlSeconds(token: string): number {
  const decoded = jwt.decode(token) as { exp?: number } | null;
  if (!decoded?.exp) return 0;
  const remaining = decoded.exp - Math.floor(Date.now() / 1000);
  return Math.max(0, remaining);
}
