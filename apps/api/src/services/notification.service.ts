/**
 * Notification Service — in-app notifications via Redis.
 * Email notifications are stubbed (real implementation would use SES or SendGrid).
 */

import { getRedisClient } from "../lib/redis.js";
import { logger } from "../lib/logger.js";

const NOTIFICATION_MAX = 50;
const NOTIFICATION_TTL = 7 * 24 * 60 * 60; // 7 days

export interface Notification {
  type: string;
  message: string;
  timestamp: string;
  read?: boolean;
  metadata?: Record<string, unknown>;
}

// ─────────────────────────────────────────────
// Core push
// ─────────────────────────────────────────────

export async function pushNotification(
  userId: string,
  notification: Omit<Notification, "timestamp">,
): Promise<void> {
  try {
    const redis = getRedisClient();
    const entry = JSON.stringify({ ...notification, timestamp: new Date().toISOString(), read: false });
    await redis.lpush(`notifications:${userId}`, entry);
    await redis.ltrim(`notifications:${userId}`, 0, NOTIFICATION_MAX - 1);
    await redis.expire(`notifications:${userId}`, NOTIFICATION_TTL);
    logger.debug({ userId, type: notification.type }, "Notification pushed");
  } catch (err) {
    logger.warn({ err, userId }, "Failed to push notification");
  }
}

// ─────────────────────────────────────────────
// Get notifications
// ─────────────────────────────────────────────

export async function getNotifications(userId: string): Promise<Notification[]> {
  try {
    const redis = getRedisClient();
    const items = await redis.lrange(`notifications:${userId}`, 0, -1);
    return items.map((item) => {
      try { return JSON.parse(item) as Notification; }
      catch { return { type: "unknown", message: item, timestamp: new Date().toISOString() }; }
    });
  } catch (err) {
    logger.warn({ err, userId }, "Failed to get notifications");
    return [];
  }
}

// ─────────────────────────────────────────────
// Mark all read
// ─────────────────────────────────────────────

export async function markAllRead(userId: string): Promise<void> {
  try {
    const redis = getRedisClient();
    const items = await redis.lrange(`notifications:${userId}`, 0, -1);
    const updated = items.map((item) => {
      try {
        const n = JSON.parse(item) as Notification;
        return JSON.stringify({ ...n, read: true });
      } catch { return item; }
    });
    if (updated.length > 0) {
      await redis.del(`notifications:${userId}`);
      await redis.rpush(`notifications:${userId}`, ...updated);
      await redis.expire(`notifications:${userId}`, NOTIFICATION_TTL);
    }
  } catch (err) {
    logger.warn({ err, userId }, "Failed to mark notifications as read");
  }
}

// ─────────────────────────────────────────────
// Typed notification helpers
// ─────────────────────────────────────────────

export async function notifySpacedRepetition(userId: string, topicTitle: string, subjectName: string): Promise<void> {
  await pushNotification(userId, {
    type: "spaced_repetition_due",
    message: `Time to review "${topicTitle}" (${subjectName})`,
    metadata: { topicTitle, subjectName },
  });
}

export async function notifyExamProximity(userId: string, subjectName: string, daysUntilExam: number): Promise<void> {
  await pushNotification(userId, {
    type: "exam_proximity",
    message: `${subjectName} exam in ${daysUntilExam} day${daysUntilExam !== 1 ? "s" : ""}! Review your weak topics.`,
    metadata: { subjectName, daysUntilExam },
  });
}

export async function notifyGreenModeDeferred(userId: string, jobName: string): Promise<void> {
  await pushNotification(userId, {
    type: "green_mode_deferred",
    message: `Your ${jobName} job has been deferred to a low-carbon grid window.`,
    metadata: { jobName },
  });
}

export async function notifyGreenModeReleased(userId: string, jobName: string): Promise<void> {
  await pushNotification(userId, {
    type: "green_mode_released",
    message: `Your deferred ${jobName} job is now processing in a low-carbon window.`,
    metadata: { jobName },
  });
}

export async function notifyBadgeAwarded(userId: string, badgeType: string): Promise<void> {
  const badgeNames: Record<string, string> = {
    carbon_conscious_learner: "Carbon Conscious Learner 🌿",
    green_study_streak: "Green Study Streak 🔥",
  };
  await pushNotification(userId, {
    type: "badge_awarded",
    message: `You earned the "${badgeNames[badgeType] ?? badgeType}" badge!`,
    metadata: { badgeType },
  });
}

export async function notifyPaymentFailed(userId: string): Promise<void> {
  await pushNotification(userId, {
    type: "payment_failed",
    message: "Your subscription payment failed. You have a 7-day grace period to update your payment method.",
  });
}

export async function notifyTemplateUpdated(userId: string, templateName: string): Promise<void> {
  await pushNotification(userId, {
    type: "template_updated",
    message: `The template "${templateName}" has been updated by your professor.`,
    metadata: { templateName },
  });
}

export async function notifyTemplateRetired(userId: string, templateName: string): Promise<void> {
  await pushNotification(userId, {
    type: "template_retired",
    message: `The template "${templateName}" has been retired by your professor.`,
    metadata: { templateName },
  });
}

// ─────────────────────────────────────────────
// Email stub
// ─────────────────────────────────────────────

export async function sendEmail(to: string, subject: string, body: string): Promise<void> {
  logger.info({ to, subject }, "Email notification stub — set SES/SendGrid credentials for real emails");
  // Real implementation: await sesClient.sendEmail({ to, subject, body });
}
