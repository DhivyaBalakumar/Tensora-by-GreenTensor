/**
 * Notifications routes — in-app notification delivery.
 */

import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { getNotifications, markAllRead } from "../../services/notification.service.js";

const router = Router();

router.get("/", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const notifications = await getNotifications(req.user.sub);
    res.json({ notifications });
  } catch (err) { next(err); }
});

router.post("/read-all", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    await markAllRead(req.user.sub);
    res.status(204).send();
  } catch (err) { next(err); }
});

export default router;
