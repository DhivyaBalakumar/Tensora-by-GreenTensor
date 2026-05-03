/**
 * Billing routes — subscription and institutional license management.
 */

import { Router } from "express";
import { z } from "zod";

import { requireAuth, requireRole } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateBody } from "../../middleware/validate.js";
import {
  subscribe,
  cancelSubscription,
  getBillingHistory,
  purchaseInstitutionalLicense,
  updateSeatCount,
  handleStripeWebhook,
} from "../../services/billing.service.js";

const router = Router();

router.post("/subscribe", requireAuth, validateBody(z.object({
  planType: z.enum(["monthly", "semester"]),
})), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { planType } = req.body as { planType: "monthly" | "semester" };
    const sub = await subscribe(req.user.sub, planType);
    res.status(201).json({ subscription: sub });
  } catch (err) { next(err); }
});

router.post("/cancel", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    await cancelSubscription(req.user.sub);
    res.status(204).send();
  } catch (err) { next(err); }
});

router.get("/history", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const history = await getBillingHistory(req.user.sub);
    res.json({ history });
  } catch (err) { next(err); }
});

router.post("/institution/license", requireAuth, requireRole("institution_admin", "super_admin"), validateBody(z.object({
  institutionId: z.string().uuid(),
  seatCount: z.number().int().positive(),
})), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { institutionId, seatCount } = req.body as { institutionId: string; seatCount: number };
    const license = await purchaseInstitutionalLicense(institutionId, seatCount);
    res.status(201).json({ license });
  } catch (err) { next(err); }
});

router.put("/institution/seats", requireAuth, requireRole("institution_admin", "super_admin"), validateBody(z.object({
  institutionId: z.string().uuid(),
  seatCount: z.number().int().positive(),
})), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { institutionId, seatCount } = req.body as { institutionId: string; seatCount: number };
    const license = await updateSeatCount(institutionId, seatCount);
    res.json({ license });
  } catch (err) { next(err); }
});

router.post("/webhook", async (req, res, next) => {
  try {
    const eventType = (req.body as { type?: string }).type ?? "unknown";
    await handleStripeWebhook(eventType, req.body);
    res.json({ received: true });
  } catch (err) { next(err); }
});

export default router;
