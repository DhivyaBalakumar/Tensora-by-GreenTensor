/**
 * Onboarding routes — College/Department profile endpoints.
 *
 * GET  /institutions          — list all institutions (public)
 * GET  /departments           — list departments for an institution (public)
 * PUT  /profile               — save College_Department_Profile (requireAuth)
 * GET  /profile/:userId       — get profile (requireAuth, own profile or admin)
 */

import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateBody, validateQuery } from "../../middleware/validate.js";
import {
  getProfile,
  listDepartments,
  listInstitutions,
  saveProfile,
  validateProfileComplete,
} from "../../services/onboarding.service.js";

const router = Router();

// ─────────────────────────────────────────────
// Zod schemas
// ─────────────────────────────────────────────

const departmentsQuerySchema = z.object({
  institutionId: z.string().uuid("institutionId must be a valid UUID"),
});

const saveProfileBodySchema = z.object({
  userRole: z.enum(["student", "professor"]),
  institutionId: z.string().uuid("institutionId must be a valid UUID"),
  collegeId: z.string().uuid("collegeId must be a valid UUID"),
  departmentId: z.string().uuid("departmentId must be a valid UUID"),
});

// ─────────────────────────────────────────────
// GET /institutions — public
// ─────────────────────────────────────────────

router.get("/institutions", async (_req, res, next) => {
  try {
    const institutions = await listInstitutions();
    res.json({ institutions });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────
// GET /departments?institutionId=uuid — public
// ─────────────────────────────────────────────

router.get(
  "/departments",
  validateQuery(departmentsQuerySchema),
  async (req, res, next) => {
    try {
      const { institutionId } = req.query as z.infer<typeof departmentsQuerySchema>;
      const colleges = await listDepartments(institutionId);
      res.json({ colleges });
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// PUT /profile — requireAuth
// ─────────────────────────────────────────────

router.put(
  "/profile",
  requireAuth,
  validateBody(saveProfileBodySchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      const userId = req.user.sub;
      const { userRole, institutionId, collegeId, departmentId } =
        req.body as z.infer<typeof saveProfileBodySchema>;

      // Students can only save their own role; professors likewise.
      // Admins may save on behalf of any user (future use).
      const callerRole = req.user.role;
      if (
        callerRole !== "institution_admin" &&
        callerRole !== "super_admin" &&
        callerRole !== userRole
      ) {
        throw new AppError(403, "FORBIDDEN", "Cannot save a profile for a different role");
      }

      const profile = await saveProfile(
        userId,
        userRole,
        institutionId,
        collegeId,
        departmentId,
      );

      const isComplete = await validateProfileComplete(userId, userRole);

      res.json({ profile, profileComplete: isComplete });
    } catch (err) {
      next(err);
    }
  },
);

// ─────────────────────────────────────────────
// GET /profile/:userId — requireAuth
// ─────────────────────────────────────────────

router.get("/profile/:userId", requireAuth, async (req, res, next) => {
  try {
    const { userId } = req.params;
    if (!userId) throw new AppError(400, "BAD_REQUEST", "userId param is required");
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const callerRole = req.user.role;
    const callerId = req.user.sub;

    // Only the user themselves or an admin can view a profile
    if (
      callerId !== userId &&
      callerRole !== "institution_admin" &&
      callerRole !== "super_admin"
    ) {
      throw new AppError(403, "FORBIDDEN", "Cannot access another user's profile");
    }

    // Determine which role to look up: prefer the caller's own role,
    // admins can pass ?role= query param to look up a specific role.
    const roleParam = req.query["role"] as string | undefined;
    const callerOwnRole = req.user.role;
    const userRole =
      roleParam && ["student", "professor"].includes(roleParam)
        ? roleParam
        : callerOwnRole === "student" || callerOwnRole === "professor"
          ? callerOwnRole
          : "student";

    const profile = await getProfile(userId, userRole);

    if (!profile) {
      throw new AppError(404, "PROFILE_NOT_FOUND", "Profile not found for this user");
    }

    const isComplete = await validateProfileComplete(userId, userRole);

    res.json({ profile, profileComplete: isComplete });
  } catch (err) {
    next(err);
  }
});

export default router;
