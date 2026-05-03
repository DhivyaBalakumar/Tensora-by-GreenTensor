/**
 * Billing Service — Stripe subscription management and institutional licensing.
 * Stripe integration is stubbed for development (no real API calls without STRIPE_SECRET_KEY).
 */

import { query, withTransaction } from "../lib/database.js";
import { logger } from "../lib/logger.js";
import { AppError } from "../middleware/errorHandler.js";

// ─────────────────────────────────────────────
// DB row types
// ─────────────────────────────────────────────

interface SubscriptionRow {
  id: string;
  student_id: string;
  plan_type: "monthly" | "semester";
  stripe_sub_id: string | null;
  status: "active" | "grace" | "restricted" | "cancelled";
  started_at: string;
  expires_at: string;
  created_at: string;
}

interface LicenseRow {
  id: string;
  institution_id: string;
  seat_count: number;
  seats_used: number;
  stripe_sub_id: string | null;
  status: "active" | "expired";
  started_at: string;
  expires_at: string;
}

// ─────────────────────────────────────────────
// subscribe
// ─────────────────────────────────────────────

export async function subscribe(
  studentId: string,
  planType: "monthly" | "semester",
): Promise<SubscriptionRow> {
  const now = new Date();
  const expiresAt = new Date(now);
  if (planType === "monthly") {
    expiresAt.setMonth(expiresAt.getMonth() + 1);
  } else {
    expiresAt.setDate(expiresAt.getDate() + 120);
  }

  // Stub: in production this would create a Stripe subscription
  const stripeSubId = `sub_stub_${Date.now()}`;

  const rows = await withTransaction(async (client) => {
    const result = await client.query<SubscriptionRow>(
      `INSERT INTO subscriptions (student_id, plan_type, stripe_sub_id, status, started_at, expires_at)
       VALUES ($1, $2, $3, 'active', $4, $5)
       RETURNING *`,
      [studentId, planType, stripeSubId, now.toISOString(), expiresAt.toISOString()],
    );
    const sub = result.rows[0];
    if (!sub) throw new AppError(500, "SUBSCRIPTION_FAILED", "Failed to create subscription");

    // Link subscription to student
    await client.query(
      "UPDATE students SET subscription_id = $1 WHERE id = $2",
      [sub.id, studentId],
    );

    return result.rows;
  });

  const sub = rows[0]!;
  logger.info({ studentId, planType, subId: sub.id }, "Subscription created");
  return sub;
}

// ─────────────────────────────────────────────
// cancelSubscription
// ─────────────────────────────────────────────

export async function cancelSubscription(studentId: string): Promise<void> {
  const rows = await query<{ id: string }>(
    `UPDATE subscriptions SET status = 'cancelled'
     WHERE student_id = $1 AND status IN ('active', 'grace')
     RETURNING id`,
    [studentId],
  );
  if (rows.length === 0) throw new AppError(404, "NO_SUBSCRIPTION", "No active subscription found");
  logger.info({ studentId }, "Subscription cancelled");
}

// ─────────────────────────────────────────────
// getBillingHistory
// ─────────────────────────────────────────────

export async function getBillingHistory(studentId: string): Promise<SubscriptionRow[]> {
  return query<SubscriptionRow>(
    "SELECT * FROM subscriptions WHERE student_id = $1 ORDER BY created_at DESC",
    [studentId],
  );
}

// ─────────────────────────────────────────────
// purchaseInstitutionalLicense
// ─────────────────────────────────────────────

export async function purchaseInstitutionalLicense(
  institutionId: string,
  seatCount: number,
): Promise<LicenseRow> {
  const now = new Date();
  const expiresAt = new Date(now);
  expiresAt.setFullYear(expiresAt.getFullYear() + 1);

  const stripeSubId = `sub_inst_stub_${Date.now()}`;

  const rows = await query<LicenseRow>(
    `INSERT INTO licenses (institution_id, seat_count, stripe_sub_id, status, started_at, expires_at)
     VALUES ($1, $2, $3, 'active', $4, $5)
     RETURNING *`,
    [institutionId, seatCount, stripeSubId, now.toISOString(), expiresAt.toISOString()],
  );
  const license = rows[0];
  if (!license) throw new AppError(500, "LICENSE_FAILED", "Failed to create license");

  // Link license to institution
  await query(
    "UPDATE institutions SET license_id = $1 WHERE id = $2",
    [license.id, institutionId],
  );

  logger.info({ institutionId, seatCount, licenseId: license.id }, "Institutional license created");
  return license;
}

// ─────────────────────────────────────────────
// updateSeatCount
// ─────────────────────────────────────────────

export async function updateSeatCount(
  institutionId: string,
  seatCount: number,
): Promise<LicenseRow> {
  const rows = await query<LicenseRow>(
    `UPDATE licenses SET seat_count = $1
     WHERE institution_id = $2 AND status = 'active'
     RETURNING *`,
    [seatCount, institutionId],
  );
  if (rows.length === 0) throw new AppError(404, "NO_LICENSE", "No active license found");
  logger.info({ institutionId, seatCount }, "Seat count updated");
  return rows[0]!;
}

// ─────────────────────────────────────────────
// handleWebhook (stub)
// ─────────────────────────────────────────────

export async function handleStripeWebhook(
  eventType: string,
  _payload: unknown,
): Promise<void> {
  logger.info({ eventType }, "Stripe webhook received (stub)");
  // In production: handle payment_intent.succeeded, invoice.payment_failed, etc.
}
