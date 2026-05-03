/**
 * BullMQ queue helpers for ingestion, embedding, aids, and green-mode jobs.
 *
 * Queue names:
 *   tensora:ingestion  — file ingestion jobs
 *   tensora:embeddings — topic embedding jobs
 *   tensora:aids       — study aid generation jobs
 *   tensora:green-mode — deferred green study mode jobs
 */

import { Queue } from "bullmq";

import { logger } from "./logger.js";
import { getRedisClient } from "./redis.js";

// ─────────────────────────────────────────────
// Queue singletons
// ─────────────────────────────────────────────

let ingestionQueue: Queue | null = null;
let embeddingQueue: Queue | null = null;
let aidsQueue: Queue | null = null;
let greenModeQueue: Queue | null = null;

function getConnection() {
  // BullMQ requires an ioredis connection
  return getRedisClient();
}

export function getIngestionQueue(): Queue {
  if (!ingestionQueue) {
    ingestionQueue = new Queue("tensora:ingestion", {
      connection: getConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 50 },
      },
    });
    logger.info("BullMQ ingestion queue initialized");
  }
  return ingestionQueue;
}

export function getEmbeddingQueue(): Queue {
  if (!embeddingQueue) {
    embeddingQueue = new Queue("tensora:embeddings", {
      connection: getConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 50 },
      },
    });
    logger.info("BullMQ embedding queue initialized");
  }
  return embeddingQueue;
}

export function getAidsQueue(): Queue {
  if (!aidsQueue) {
    aidsQueue = new Queue("tensora:aids", {
      connection: getConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 50 },
      },
    });
    logger.info("BullMQ aids queue initialized");
  }
  return aidsQueue;
}

export function getGreenModeQueue(): Queue {
  if (!greenModeQueue) {
    greenModeQueue = new Queue("tensora:green-mode", {
      connection: getConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: { count: 200 },
        removeOnFail: { count: 100 },
      },
    });
    logger.info("BullMQ green-mode queue initialized");
  }
  return greenModeQueue;
}

// ─────────────────────────────────────────────
// Job helpers
// ─────────────────────────────────────────────

export interface EmbeddingJobData {
  topicId: string;
  subjectId: string;
  studentId: string;
}

/**
 * Enqueue an embedding job for a newly ingested topic.
 */
export async function enqueueEmbeddingJob(
  topicId: string,
  subjectId: string,
  studentId: string,
): Promise<string> {
  const queue = getEmbeddingQueue();
  const job = await queue.add(
    "embed-topic",
    { topicId, subjectId, studentId } satisfies EmbeddingJobData,
    { jobId: `embed:${topicId}` },
  );
  logger.info({ jobId: job.id, topicId, subjectId }, "Embedding job enqueued");
  return job.id ?? topicId;
}

// ─────────────────────────────────────────────
// Deferred queue (tensora:deferred) — 23.2–23.3
// ─────────────────────────────────────────────

let deferredQueue: Queue | null = null;

/**
 * Get the deferred queue for non-urgent jobs held during Green Study Mode.
 * Queue name: tensora:deferred
 */
export function getDeferredQueue(): Queue {
  if (!deferredQueue) {
    deferredQueue = new Queue("tensora:deferred", {
      connection: getConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: { count: 200 },
        removeOnFail: { count: 100 },
      },
    });
    logger.info("BullMQ deferred queue initialized");
  }
  return deferredQueue;
}

/**
 * Enqueue a non-urgent job into the deferred queue.
 * Jobs are held here until grid intensity drops below threshold.
 *
 * Also stores a deferral notification in Redis:
 *   Key: deferred:jobs:{studentId}
 *   Value: LPUSH JSON entry { jobName, enqueuedAt, jobId }
 *
 * @returns The BullMQ job ID
 */
export async function enqueueDeferred(
  jobName: string,
  data: Record<string, unknown>,
  studentId: string,
): Promise<string> {
  const queue = getDeferredQueue();
  const enqueuedAt = new Date().toISOString();
  const job = await queue.add(
    jobName,
    { ...data, studentId, enqueuedAt },
    {
      jobId: `deferred:${jobName}:${studentId}:${Date.now()}`,
    },
  );

  logger.info(
    { jobId: job.id, jobName, studentId },
    "Job enqueued to deferred queue (Green Study Mode)",
  );

  // Store deferral metadata in Redis for getDeferralStatus
  try {
    const redis = getRedisClient();
    const entry = JSON.stringify({
      jobId: job.id,
      jobName,
      enqueuedAt,
    });
    await redis.lpush(`deferred:jobs:${studentId}`, entry);
    await redis.ltrim(`deferred:jobs:${studentId}`, 0, 49);
    // Set TTL of 24 hours so stale entries expire
    await redis.expire(`deferred:jobs:${studentId}`, 86400);
  } catch (err) {
    logger.warn({ err, studentId }, "Failed to store deferred job metadata in Redis");
  }

  return job.id ?? `deferred:${jobName}:${studentId}`;
}

// ─────────────────────────────────────────────
// Green Study Mode job helpers (23.2–23.3)
// ─────────────────────────────────────────────

/**
 * Enqueue a deferred green-mode job.
 *
 * Jobs are added with a 30-minute delay and re-checked against grid intensity.
 * In production a cron would poll grid intensity and release jobs earlier.
 *
 * Also stores a deferral notification in Redis (23.4):
 *   Key: notifications:{studentId}
 *   Value: LPUSH JSON entry { type, message, timestamp }
 *
 * @returns The BullMQ job ID
 */
export async function enqueueGreenModeJob(
  jobType: string,
  data: Record<string, unknown>,
  studentId: string,
): Promise<string> {
  const DELAY_MS = 30 * 60 * 1000; // 30 minutes

  const queue = getGreenModeQueue();
  const job = await queue.add(
    jobType,
    { ...data, studentId },
    {
      delay: DELAY_MS,
      jobId: `green:${jobType}:${studentId}:${Date.now()}`,
    },
  );

  logger.info(
    { jobId: job.id, jobType, studentId, delayMs: DELAY_MS },
    "Green-mode job enqueued (deferred)",
  );

  // Store deferral notification in Redis (23.4)
  try {
    const redis = getRedisClient();
    const notification = JSON.stringify({
      type: "green_mode_deferred",
      message: `Your ${jobType} job has been deferred to a low-carbon grid window (≤30 min).`,
      timestamp: new Date().toISOString(),
    });
    await redis.lpush(`notifications:${studentId}`, notification);
    // Keep only the last 50 notifications
    await redis.ltrim(`notifications:${studentId}`, 0, 49);
  } catch (err) {
    logger.warn({ err, studentId }, "Failed to store green-mode deferral notification");
  }

  return job.id ?? `green:${jobType}:${studentId}`;
}
