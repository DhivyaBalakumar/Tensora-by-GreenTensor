/**
 * Auth routes — student and professor authentication.
 *
 * POST /register                  — student registration
 * POST /login                     — student login
 * POST /refresh                   — refresh access token
 * POST /logout                    — revoke refresh token
 * POST /password-reset/request    — request password reset email
 * POST /password-reset/confirm    — confirm password reset with token
 * DELETE /account                 — soft-delete student account
 * POST /professor/register        — professor registration
 * POST /professor/login           — professor login
 */

import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/auth.js";
import { authRateLimiter } from "../../middleware/rateLimiter.js";
import { validateBody } from "../../middleware/validate.js";
import {
  confirmPasswordReset,
  loginProfessor,
  loginStudent,
  logout,
  refreshToken,
  registerProfessor,
  registerStudent,
  requestPasswordReset,
  softDeleteStudent,
} from "../../services/auth.service.js";

const router = Router();

// ─────────────────────────────────────────────
// Zod schemas
// ─────────────────────────────────────────────

const passwordSchema = z
  .string()
  .min(12, "Password must be at least 12 characters")
  .max(128, "Password must not exceed 128 characters");

const registerSchema = z.object({
  email: z.string().email("Invalid email address").max(255),
  password: passwordSchema,
});

const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(1, "Password is required"),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required"),
});

const logoutSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required"),
});

const passwordResetRequestSchema = z.object({
  email: z.string().email("Invalid email address"),
});

const passwordResetConfirmSchema = z.object({
  token: z.string().uuid("Invalid reset token format"),
  newPassword: passwordSchema,
});

const professorRegisterSchema = z.object({
  email: z.string().email("Invalid email address").max(255),
  password: passwordSchema,
  institutionId: z.string().uuid("Invalid institution ID"),
  collegeId: z.string().uuid("Invalid college ID"),
  departmentId: z.string().uuid("Invalid department ID"),
});

// ─────────────────────────────────────────────
// Student routes
// ─────────────────────────────────────────────

/**
 * POST /api/v1/auth/register
 * Create a new student account.
 */
router.post(
  "/register",
  authRateLimiter,
  validateBody(registerSchema),
  async (req, res, next) => {
    try {
      const { email, password } = req.body as z.infer<typeof registerSchema>;
      const result = await registerStudent(email, password);
      res.status(201).json({
        data: {
          id: result.id,
          email: result.email,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/v1/auth/login
 * Authenticate a student and issue JWT tokens.
 */
router.post(
  "/login",
  authRateLimiter,
  validateBody(loginSchema),
  async (req, res, next) => {
    try {
      const { email, password } = req.body as z.infer<typeof loginSchema>;
      const result = await loginStudent(email, password);
      res.status(200).json({
        data: {
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
          student: result.student,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/v1/auth/refresh
 * Exchange a valid refresh token for a new access token.
 */
router.post(
  "/refresh",
  authRateLimiter,
  validateBody(refreshSchema),
  async (req, res, next) => {
    try {
      const { refreshToken: token } = req.body as z.infer<typeof refreshSchema>;
      const result = await refreshToken(token);
      res.status(200).json({
        data: {
          accessToken: result.accessToken,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/v1/auth/logout
 * Revoke a refresh token (add to Redis blacklist).
 */
router.post(
  "/logout",
  validateBody(logoutSchema),
  async (req, res, next) => {
    try {
      const { refreshToken: token } = req.body as z.infer<typeof logoutSchema>;
      await logout(token);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/v1/auth/password-reset/request
 * Generate a time-limited password reset token (30 min).
 * Always returns 202 to prevent email enumeration.
 */
router.post(
  "/password-reset/request",
  authRateLimiter,
  validateBody(passwordResetRequestSchema),
  async (req, res, next) => {
    try {
      const { email } = req.body as z.infer<typeof passwordResetRequestSchema>;
      // In production the token would be emailed; here we return it for the
      // notification service to consume. The response is always 202 to prevent
      // email enumeration.
      await requestPasswordReset(email);
      res.status(202).json({
        data: {
          message: "If an account with that email exists, a password reset link has been sent.",
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/v1/auth/password-reset/confirm
 * Verify the reset token and update the password.
 */
router.post(
  "/password-reset/confirm",
  authRateLimiter,
  validateBody(passwordResetConfirmSchema),
  async (req, res, next) => {
    try {
      const { token, newPassword } = req.body as z.infer<typeof passwordResetConfirmSchema>;
      await confirmPasswordReset(token, newPassword);
      res.status(200).json({
        data: {
          message: "Password has been reset successfully.",
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * DELETE /api/v1/auth/account
 * Soft-delete the authenticated student's account (GDPR).
 */
router.delete(
  "/account",
  requireAuth,
  async (req, res, next) => {
    try {
      // req.user is guaranteed by requireAuth
      const studentId = req.user!.sub;
      await softDeleteStudent(studentId);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// Professor routes
// ─────────────────────────────────────────────

/**
 * POST /api/v1/auth/professor/register
 * Register a new professor account.
 */
router.post(
  "/professor/register",
  authRateLimiter,
  validateBody(professorRegisterSchema),
  async (req, res, next) => {
    try {
      const { email, password, institutionId, collegeId, departmentId } =
        req.body as z.infer<typeof professorRegisterSchema>;
      const result = await registerProfessor(
        email,
        password,
        institutionId,
        collegeId,
        departmentId,
      );
      res.status(201).json({
        data: {
          id: result.id,
          email: result.email,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/v1/auth/professor/login
 * Authenticate a professor and issue JWT tokens.
 */
router.post(
  "/professor/login",
  authRateLimiter,
  validateBody(loginSchema),
  async (req, res, next) => {
    try {
      const { email, password } = req.body as z.infer<typeof loginSchema>;
      const result = await loginProfessor(email, password);
      res.status(200).json({
        data: {
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
          professor: result.professor,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
