/**
 * Embedding Worker — BullMQ consumer for the `tensora:embeddings` queue.
 *
 * For each job { topicId, subjectId, studentId }:
 *   1. Fetch topic from DB (id, title, content_chunks JSONB)
 *   2. Extract text chunks from content_chunks
 *   3. Call OpenAI embeddings API (or stub if no API key) for each chunk
 *   4. Store embeddings in topic_embeddings table (upsert by topic_id + chunk_index)
 *   5. Log completion
 *
 * This file is intended to be run as a standalone process:
 *   tsx src/workers/embeddingWorker.ts
 */

import { Worker } from "bullmq";

import { env } from "../config/env.js";
import { query } from "../lib/database.js";
import { embedText, storeEmbedding } from "../lib/embeddings.js";
import { logger } from "../lib/logger.js";
import { getRedisClient } from "../lib/redis.js";
import type { EmbeddingJobData } from "../lib/queue.js";

// ─────────────────────────────────────────────
// DB row types
// ─────────────────────────────────────────────

interface TopicRow {
  id: string;
  title: string;
  content_chunks: Array<{ text: string; pageOrSlide?: number }> | null;
}

// ─────────────────────────────────────────────
// Worker
// ─────────────────────────────────────────────

const worker = new Worker<EmbeddingJobData>(
  "tensora:embeddings",
  async (job) => {
    const { topicId, subjectId, studentId } = job.data;

    logger.info({ jobId: job.id, topicId, subjectId, studentId }, "Embedding job started");

    // 1. Fetch topic from DB
    const rows = await query<TopicRow>(
      `SELECT id, title, content_chunks
       FROM topics
       WHERE id = $1`,
      [topicId],
    );

    const topic = rows[0];
    if (!topic) {
      logger.warn({ topicId }, "Topic not found — skipping embedding job");
      return;
    }

    // 2. Extract text chunks
    const chunks: string[] = [];

    if (topic.content_chunks && Array.isArray(topic.content_chunks)) {
      for (const chunk of topic.content_chunks) {
        if (chunk.text && chunk.text.trim().length > 0) {
          chunks.push(chunk.text.trim());
        }
      }
    }

    // If no chunks, use the topic title as a fallback
    if (chunks.length === 0) {
      chunks.push(topic.title);
    }

    // 3 & 4. Embed each chunk and store
    let totalTokensUsed = 0;

    for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
      const chunkText = chunks[chunkIndex]!;

      const { embedding, tokensUsed } = await embedText(chunkText);
      totalTokensUsed += tokensUsed;

      await storeEmbedding(topicId, chunkIndex, embedding);

      logger.debug(
        { topicId, chunkIndex, tokensUsed },
        "Chunk embedded and stored",
      );
    }

    // 5. Log completion
    logger.info(
      { jobId: job.id, topicId, chunksEmbedded: chunks.length, totalTokensUsed },
      "Embedding job completed",
    );
  },
  {
    connection: getRedisClient(),
    concurrency: 5,
  },
);

worker.on("completed", (job) => {
  logger.info({ jobId: job.id }, "Embedding job completed successfully");
});

worker.on("failed", (job, err) => {
  logger.error({ jobId: job?.id, err }, "Embedding job failed");
});

worker.on("error", (err) => {
  logger.error({ err }, "Embedding worker error");
});

logger.info(
  {
    queue: "tensora:embeddings",
    model: env.OPENAI_EMBEDDING_MODEL,
    hasApiKey: Boolean(env.OPENAI_API_KEY),
  },
  "Embedding worker started",
);

// Graceful shutdown
process.on("SIGTERM", async () => {
  logger.info("SIGTERM received — closing embedding worker");
  await worker.close();
  process.exit(0);
});

process.on("SIGINT", async () => {
  logger.info("SIGINT received — closing embedding worker");
  await worker.close();
  process.exit(0);
});

export { worker };
