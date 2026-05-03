/**
 * Green Mode Scheduler — polls grid intensity every 5 minutes.
 *
 * When grid intensity drops below GREEN_STUDY_GRID_THRESHOLD:
 *   - Moves waiting jobs from tensora:deferred to their target queues
 *   - Logs deferral and completion events
 *
 * Run as a standalone process:
 *   tsx src/workers/greenModeScheduler.ts
 */

import { Queue } from "bullmq";

import { env } from "../config/env.js";
import { getGridCarbonIntensity } from "../lib/gridIntensity.js";
import { logger } from "../lib/logger.js";
import { getDeferredQueue, getAidsQueue, getIngestionQueue } from "../lib/queue.js";
import { getRedisClient } from "../lib/redis.js";

// ─────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────

const POLL_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const BATCH_SIZE = 50; // max jobs to migrate per poll cycle

// ─────────────────────────────────────────────
// Target queue resolver
// ─────────────────────────────────────────────

/**
 * Map a deferred job name to its target queue.
 * Non-urgent jobs: flashcard_gen, batch_question_gen, summary_gen, viva_gen, concept_map_gen
 */
function resolveTargetQueue(jobName: string): Queue | null {
  if (
    jobName === "flashcard_gen" ||
    jobName === "summary_gen" ||
    jobName === "viva_gen" ||
    jobName === "concept_map_gen"
  ) {
    return getAidsQueue();
  }
  if (jobName === "batch_question_gen" || jobName === "embed-topic") {
    return getIngestionQueue();
  }
  // Unknown job type — log and skip
  logger.warn({ jobName }, "Unknown deferred job type — cannot resolve target queue");
  return null;
}

// ─────────────────────────────────────────────
// Migration logic
// ─────────────────────────────────────────────

/**
 * Migrate waiting jobs from tensora:deferred to their target queues.
 * Called when grid intensity drops below threshold.
 */
async function migrateJobs(): Promise<void> {
  const deferredQueue = getDeferredQueue();

  // Get waiting jobs (up to BATCH_SIZE)
  const waitingJobs = await deferredQueue.getWaiting(0, BATCH_SIZE - 1);

  if (waitingJobs.length === 0) {
    logger.debug("No deferred jobs to migrate");
    return;
  }

  logger.info({ count: waitingJobs.length }, "Migrating deferred jobs to target queues");

  let migrated = 0;
  let skipped = 0;

  for (const job of waitingJobs) {
    const targetQueue = resolveTargetQueue(job.name);
    if (!targetQueue) {
      skipped++;
      continue;
    }

    try {
      // Add to target queue
      await targetQueue.add(job.name, job.data, {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
      });

      // Remove from deferred queue
      await job.remove();

      // Notify student via Redis
      const studentId = job.data.studentId as string | undefined;
      if (studentId) {
        try {
          const redis = getRedisClient();
          const notification = JSON.stringify({
            type: "green_mode_job_released",
            message: `Your deferred ${job.name} job is now processing in a low-carbon window.`,
            timestamp: new Date().toISOString(),
          });
          await redis.lpush(`notifications:${studentId}`, notification);
          await redis.ltrim(`notifications:${studentId}`, 0, 49);

          // Remove from deferred:jobs tracking key
          const entries = await redis.lrange(`deferred:jobs:${studentId}`, 0, -1);
          for (const entry of entries) {
            try {
              const parsed = JSON.parse(entry) as { jobId?: string };
              if (parsed.jobId === job.id) {
                await redis.lrem(`deferred:jobs:${studentId}`, 1, entry);
                break;
              }
            } catch {
              // ignore malformed entries
            }
          }
        } catch (err) {
          logger.warn({ err, studentId }, "Failed to send job-released notification");
        }
      }

      migrated++;
      logger.info(
        { jobId: job.id, jobName: job.name, targetQueue: targetQueue.name },
        "Deferred job migrated to target queue",
      );
    } catch (err) {
      logger.error({ err, jobId: job.id, jobName: job.name }, "Failed to migrate deferred job");
      skipped++;
    }
  }

  logger.info({ migrated, skipped }, "Deferred job migration complete");
}

// ─────────────────────────────────────────────
// Scheduler loop
// ─────────────────────────────────────────────

async function pollAndSchedule(): Promise<void> {
  try {
    const { intensity, isLive, zone } = await getGridCarbonIntensity();
    const threshold = env.GREEN_STUDY_GRID_THRESHOLD;

    logger.info(
      { intensity, isLive, zone, threshold },
      "Green mode scheduler: grid intensity polled",
    );

    if (intensity < threshold) {
      logger.info(
        { intensity, threshold, zone },
        "Grid intensity below threshold — releasing deferred jobs",
      );
      await migrateJobs();
    } else {
      logger.debug(
        { intensity, threshold },
        "Grid intensity above threshold — keeping jobs deferred",
      );
    }
  } catch (err) {
    logger.error({ err }, "Green mode scheduler poll error");
  }
}

// ─────────────────────────────────────────────
// Start
// ─────────────────────────────────────────────

logger.info(
  { pollIntervalMs: POLL_INTERVAL_MS, threshold: env.GREEN_STUDY_GRID_THRESHOLD },
  "Green mode scheduler started",
);

// Run immediately on startup, then on interval
void pollAndSchedule();
const intervalHandle = setInterval(() => void pollAndSchedule(), POLL_INTERVAL_MS);

// Graceful shutdown
process.on("SIGTERM", () => {
  logger.info("SIGTERM received — stopping green mode scheduler");
  clearInterval(intervalHandle);
  process.exit(0);
});

process.on("SIGINT", () => {
  logger.info("SIGINT received — stopping green mode scheduler");
  clearInterval(intervalHandle);
  process.exit(0);
});
