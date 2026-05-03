/**
 * Auth Service — business logic for student and professor authentication.
 *
 * Security:
 * - Passwords hashed with bcrypt cost factor from env (default 12).
 * - Account lockout after 5 failed attempts (15-min window), stored in Redis.
 * - Refresh tokens blacklisted in Redis on logout.
 * - Password reset tokens stored in Redis with 30-min TTL.
 * - Soft delete sets deleted_at; hard delete is a scheduled job.
 */

import bcrypt from "bcrypt";
import { v4 as uuidv4 } from "uuid";

import { env } from "../config/env.js";
import { query, withTransaction } from "../lib/database.js";
import { getRedisClient } from "../lib/redis.js";
import { AppError } from "../middleware/errorHandler.js";
import {
  blacklistToken,
  getRemainingTtlSeconds,
  issueAccessToken,
  issueRefreshToken,
  verifyRefreshToken,
  isBlacklisted,
} from "./token.service.js";

// ─────────────────────────────────────────────
// Redis key helpers
// ─────────────────────────────────────────────

const LOCKOUT_PREFIX = "auth:lockout:";
const FAILED_ATTEMPTS_PREFIX = "auth:failed:";
const RESET_TOKEN_PREFIX = "auth:reset:";

function lockoutKey(email: string): string {
  return `${LOCKOUT_PREFIX}${email.toLowerCase()}`;
}

function failedAttemptsKey(email: string): string {
  return `${FAILED_ATTEMPTS_PREFIX}${email.toLowerCase()}`;
}

function resetTokenKey(token: string): string {
  return `${RESET_TOKEN_PREFIX}${token}`;
}

// ─────────────────────────────────────────────
// DB row types
// ─────────────────────────────────────────────

interface StudentRow {
  id: string;
  email: string;
  password_hash: string | null;
  deleted_at: string | null;
}

interface ProfessorRow {
  id: string;
  email: string;
  password_hash: string;
}

// ─────────────────────────────────────────────
// Lockout helpers
// ─────────────────────────────────────────────

/**
 * Track a failed login attempt. Locks the account after
 * LOCKOUT_MAX_ATTEMPTS consecutive failures for LOCKOUT_DURATION_MINUTES.
 */
export async function trackFailedLogin(email: string): Promise<void> {
  const redis = getRedisClient();
  const attemptsKey = failedAttemptsKey(email);
  const lockKey = lockoutKey(email);

  const attempts = await redis.incr(attemptsKey);

  // Set expiry on the counter (sliding window)
  const windowSeconds = env.LOCKOUT_DURATION_MINUTES * 60;
  await redis.expire(attemptsKey, windowSeconds);

  if (attempts >= env.LOCKOUT_MAX_ATTEMPTS) {
    // Lock the account
    await redis.set(lockKey, "1", "EX", windowSeconds);
  }
}

/**
 * Clear failed login counter on successful authentication.
 */
export async function clearFailedLogins(email: string): Promise<void> {
  const redis = getRedisClient();
  await redis.del(failedAttemptsKey(email));
  await redis.del(lockoutKey(email));
}

/**
 * Check whether an account is currently locked out.
 */
async function isLockedOut(email: string): Promise<boolean> {
  const redis = getRedisClient();
  const value = await redis.get(lockoutKey(email));
  return value !== null;
}

// ─────────────────────────────────────────────
// Student registration
// ─────────────────────────────────────────────

export interface RegisterStudentResult {
  id: string;
  email: string;
}

/**
 * Register a new student account.
 * Validates uniqueness, hashes password with bcrypt, inserts into DB.
 */
export async function registerStudent(
  email: string,
  password: string,
): Promise<RegisterStudentResult> {
  const normalizedEmail = email.toLowerCase().trim();

  // Check for existing account
  const existing = await query<StudentRow>(
    "SELECT id FROM students WHERE email = $1 AND deleted_at IS NULL",
    [normalizedEmail],
  );
  if (existing.length > 0) {
    throw new AppError(409, "EMAIL_ALREADY_EXISTS", "An account with this email already exists");
  }

  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);

  const rows = await query<{ id: string; email: string }>(
    `INSERT INTO students (email, password_hash)
     VALUES ($1, $2)
     RETURNING id, email`,
    [normalizedEmail, passwordHash],
  );

  const row = rows[0];
  if (!row) {
    throw new AppError(500, "REGISTRATION_FAILED", "Failed to create student account");
  }

  return { id: row.id, email: row.email };
}

// ─────────────────────────────────────────────
// Student login
// ─────────────────────────────────────────────

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  student: { id: string; email: string };
}

/**
 * Authenticate a student with email and password.
 * Checks lockout, verifies bcrypt hash, issues JWT tokens.
 */
export async function loginStudent(
  email: string,
  password: string,
): Promise<LoginResult> {
  const normalizedEmail = email.toLowerCase().trim();

  // Check lockout before any DB query (fail fast)
  if (await isLockedOut(normalizedEmail)) {
    throw new AppError(
      429,
      "ACCOUNT_LOCKED",
      `Account is temporarily locked due to too many failed login attempts. Try again in ${env.LOCKOUT_DURATION_MINUTES} minutes.`,
    );
  }

  const rows = await query<StudentRow>(
    "SELECT id, email, password_hash, deleted_at FROM students WHERE email = $1",
    [normalizedEmail],
  );

  const student = rows[0];

  // Constant-time failure path: always hash-compare even if user not found
  const dummyHash = "$2b$12$invalidhashfortimingnormalization000000000000000000000";
  const hashToCompare = student?.password_hash ?? dummyHash;

  const passwordMatch = await bcrypt.compare(password, hashToCompare);

  if (!student || !passwordMatch || student.deleted_at !== null) {
    // Only track failed attempts for real (non-deleted) accounts
    if (student && student.deleted_at === null) {
      await trackFailedLogin(normalizedEmail);
    }
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  // Successful login — clear any failed attempt counters
  await clearFailedLogins(normalizedEmail);

  const accessToken = issueAccessToken({
    sub: student.id,
    email: student.email,
    role: "student",
  });

  const refreshToken = issueRefreshToken({
    sub: student.id,
    email: student.email,
    role: "student",
    jti: uuidv4(),
  });

  return {
    accessToken,
    refreshToken,
    student: { id: student.id, email: student.email },
  };
}

// ─────────────────────────────────────────────
// Token refresh
// ─────────────────────────────────────────────

export interface RefreshResult {
  accessToken: string;
}

/**
 * Verify a refresh token and issue a new access token.
 * Rejects blacklisted tokens.
 */
export async function refreshToken(token: string): Promise<RefreshResult> {
  // Check blacklist first
  if (await isBlacklisted(token)) {
    throw new AppError(401, "TOKEN_REVOKED", "Refresh token has been revoked");
  }

  let payload;
  try {
    payload = verifyRefreshToken(token);
  } catch {
    throw new AppError(401, "INVALID_TOKEN", "Invalid or expired refresh token");
  }

  const accessToken = issueAccessToken({
    sub: payload.sub,
    email: payload.email,
    role: payload.role,
  });

  return { accessToken };
}

// ─────────────────────────────────────────────
// Logout
// ─────────────────────────────────────────────

/**
 * Revoke a refresh token by adding it to the Redis blacklist.
 * TTL is set to the token's remaining lifetime.
 */
export async function logout(token: string): Promise<void> {
  const ttl = getRemainingTtlSeconds(token);
  if (ttl > 0) {
    await blacklistToken(token, ttl);
  }
}

// ─────────────────────────────────────────────
// Password reset
// ─────────────────────────────────────────────

export interface PasswordResetRequestResult {
  /** The reset token — in production this would be emailed, not returned */
  token: string;
}

/**
 * Generate a time-limited password reset token and store it in Redis.
 * In production, the token would be sent via email; here we return it
 * for the email service to consume.
 */
export async function requestPasswordReset(
  email: string,
): Promise<PasswordResetRequestResult> {
  const normalizedEmail = email.toLowerCase().trim();

  // Verify account exists (but don't reveal whether it does to the caller)
  const rows = await query<{ id: string }>(
    "SELECT id FROM students WHERE email = $1 AND deleted_at IS NULL",
    [normalizedEmail],
  );

  const token = uuidv4();

  if (rows.length > 0) {
    // Store token → email mapping in Redis with 30-min TTL
    const ttlSeconds = env.PASSWORD_RESET_EXPIRY_MINUTES * 60;
    const redis = getRedisClient();
    await redis.set(resetTokenKey(token), normalizedEmail, "EX", ttlSeconds);
  }

  // Always return a token to prevent email enumeration
  return { token };
}

/**
 * Verify a password reset token and update the student's password hash.
 */
export async function confirmPasswordReset(
  token: string,
  newPassword: string,
): Promise<void> {
  const redis = getRedisClient();
  const email = await redis.get(resetTokenKey(token));

  if (!email) {
    throw new AppError(400, "INVALID_RESET_TOKEN", "Password reset token is invalid or has expired");
  }

  const passwordHash = await bcrypt.hash(newPassword, env.BCRYPT_ROUNDS);

  await withTransaction(async (client) => {
    await client.query(
      "UPDATE students SET password_hash = $1 WHERE email = $2 AND deleted_at IS NULL",
      [passwordHash, email],
    );
    // Invalidate the reset token
    await redis.del(resetTokenKey(token));
  });
}

// ─────────────────────────────────────────────
// Account deletion (soft delete)
// ─────────────────────────────────────────────

/**
 * Soft-delete a student account by setting deleted_at = now().
 * Hard deletion is handled by a scheduled job within 30 days.
 */
export async function softDeleteStudent(studentId: string): Promise<void> {
  const result = await query<{ id: string }>(
    `UPDATE students
     SET deleted_at = now()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING id`,
    [studentId],
  );

  if (result.length === 0) {
    throw new AppError(404, "STUDENT_NOT_FOUND", "Student account not found");
  }
}

// ─────────────────────────────────────────────
// Professor registration & login
// ─────────────────────────────────────────────

export interface RegisterProfessorResult {
  id: string;
  email: string;
}

/**
 * Register a new professor account.
 * Professors must belong to an existing institution, college, and department.
 */
export async function registerProfessor(
  email: string,
  password: string,
  institutionId: string,
  collegeId: string,
  departmentId: string,
): Promise<RegisterProfessorResult> {
  const normalizedEmail = email.toLowerCase().trim();

  const existing = await query<ProfessorRow>(
    "SELECT id FROM professors WHERE email = $1",
    [normalizedEmail],
  );
  if (existing.length > 0) {
    throw new AppError(409, "EMAIL_ALREADY_EXISTS", "An account with this email already exists");
  }

  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);

  const rows = await query<{ id: string; email: string }>(
    `INSERT INTO professors (email, password_hash, institution_id, college_id, department_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, email`,
    [normalizedEmail, passwordHash, institutionId, collegeId, departmentId],
  );

  const row = rows[0];
  if (!row) {
    throw new AppError(500, "REGISTRATION_FAILED", "Failed to create professor account");
  }

  return { id: row.id, email: row.email };
}

export interface ProfessorLoginResult {
  accessToken: string;
  refreshToken: string;
  professor: { id: string; email: string };
}

/**
 * Authenticate a professor with email and password.
 * Same lockout and security standards as student login.
 */
export async function loginProfessor(
  email: string,
  password: string,
): Promise<ProfessorLoginResult> {
  const normalizedEmail = email.toLowerCase().trim();

  if (await isLockedOut(normalizedEmail)) {
    throw new AppError(
      429,
      "ACCOUNT_LOCKED",
      `Account is temporarily locked due to too many failed login attempts. Try again in ${env.LOCKOUT_DURATION_MINUTES} minutes.`,
    );
  }

  const rows = await query<ProfessorRow>(
    "SELECT id, email, password_hash FROM professors WHERE email = $1",
    [normalizedEmail],
  );

  const professor = rows[0];

  const dummyHash = "$2b$12$invalidhashfortimingnormalization000000000000000000000";
  const hashToCompare = professor?.password_hash ?? dummyHash;

  const passwordMatch = await bcrypt.compare(password, hashToCompare);

  if (!professor || !passwordMatch) {
    if (professor) {
      await trackFailedLogin(normalizedEmail);
    }
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  await clearFailedLogins(normalizedEmail);

  const accessToken = issueAccessToken({
    sub: professor.id,
    email: professor.email,
    role: "professor",
  });

  const refreshToken = issueRefreshToken({
    sub: professor.id,
    email: professor.email,
    role: "professor",
    jti: uuidv4(),
  });

  return {
    accessToken,
    refreshToken,
    professor: { id: professor.id, email: professor.email },
  };
}
