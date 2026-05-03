/**
 * Embeddings library — wraps OpenAI embeddings API with a deterministic stub
 * for development environments where OPENAI_API_KEY is not set.
 *
 * Exports:
 *   embedText(text)                  — embed a single string
 *   embedBatch(texts)                — batch embed up to 100 strings
 *   storeEmbedding(...)              — upsert into topic_embeddings
 *   searchSimilarChunks(...)         — pgvector cosine similarity search
 */

import OpenAI from "openai";

import { env } from "../config/env.js";
import { query } from "./database.js";
import { logger } from "./logger.js";

// ─────────────────────────────────────────────
// OpenAI client (lazy singleton)
// ─────────────────────────────────────────────

let openaiClient: OpenAI | null = null;

function getOpenAI(): OpenAI {
  if (!openaiClient) {
    openaiClient = new OpenAI({ apiKey: env.OPENAI_API_KEY });
  }
  return openaiClient;
}

// ─────────────────────────────────────────────
// Stub embedding — deterministic 1536-dim float array
// ─────────────────────────────────────────────

function stubEmbedding(): number[] {
  return Array.from({ length: env.EMBEDDING_DIMENSIONS }, (_, i) => Math.sin(i * 0.01));
}

// ─────────────────────────────────────────────
// embedText
// ─────────────────────────────────────────────

export interface EmbedResult {
  embedding: number[];
  tokensUsed: number;
}

/**
 * Embed a single text string.
 * Falls back to a deterministic stub when OPENAI_API_KEY is not configured.
 */
export async function embedText(text: string): Promise<EmbedResult> {
  if (!env.OPENAI_API_KEY) {
    logger.debug("OPENAI_API_KEY not set — using stub embedding");
    return { embedding: stubEmbedding(), tokensUsed: 0 };
  }

  const response = await getOpenAI().embeddings.create({
    model: env.OPENAI_EMBEDDING_MODEL,
    input: text,
    dimensions: env.EMBEDDING_DIMENSIONS,
  });

  const embedding = response.data[0]?.embedding ?? stubEmbedding();
  const tokensUsed = response.usage?.total_tokens ?? 0;

  return { embedding, tokensUsed };
}

// ─────────────────────────────────────────────
// embedBatch
// ─────────────────────────────────────────────

/**
 * Batch embed up to 100 texts in a single API call.
 * Falls back to stub when OPENAI_API_KEY is not configured.
 */
export async function embedBatch(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];

  if (!env.OPENAI_API_KEY) {
    logger.debug("OPENAI_API_KEY not set — using stub embeddings for batch");
    return texts.map(() => stubEmbedding());
  }

  // OpenAI supports up to 2048 inputs per request; we cap at 100 per call
  const batches: string[][] = [];
  for (let i = 0; i < texts.length; i += 100) {
    batches.push(texts.slice(i, i + 100));
  }

  const results: number[][] = [];
  for (const batch of batches) {
    const response = await getOpenAI().embeddings.create({
      model: env.OPENAI_EMBEDDING_MODEL,
      input: batch,
      dimensions: env.EMBEDDING_DIMENSIONS,
    });
    // Sort by index to preserve order
    const sorted = [...response.data].sort((a, b) => (a.index as number) - (b.index as number));
    results.push(...sorted.map((d) => d.embedding as number[]));
  }

  return results;
}

// ─────────────────────────────────────────────
// storeEmbedding
// ─────────────────────────────────────────────

/**
 * Upsert an embedding vector into the topic_embeddings table.
 */
export async function storeEmbedding(
  topicId: string,
  chunkIndex: number,
  embedding: number[],
): Promise<void> {
  // pgvector expects the vector as a string like '[0.1,0.2,...]'
  const vectorLiteral = `[${embedding.join(",")}]`;

  await query(
    `INSERT INTO topic_embeddings (topic_id, chunk_index, embedding)
     VALUES ($1, $2, $3::vector)
     ON CONFLICT (topic_id, chunk_index)
     DO UPDATE SET embedding = EXCLUDED.embedding`,
    [topicId, chunkIndex, vectorLiteral],
  );
}

// ─────────────────────────────────────────────
// searchSimilarChunks
// ─────────────────────────────────────────────

export interface SimilarChunk {
  topicId: string;
  chunkIndex: number;
  score: number;
  topicTitle: string;
  documentName: string;
  pageOrSlide: number | null;
}

interface SimilarChunkRow {
  topic_id: string;
  chunk_index: number;
  score: number;
  topic_title: string;
  document_name: string;
  page_or_slide: number | null;
}

/**
 * Search for the most similar chunks to a query embedding using pgvector cosine similarity.
 * Scoped to a student's topics; optionally filtered by subjectId.
 */
export async function searchSimilarChunks(
  queryEmbedding: number[],
  studentId: string,
  subjectId?: string,
  topK: number = env.RAG_TOP_K,
): Promise<SimilarChunk[]> {
  const vectorLiteral = `[${queryEmbedding.join(",")}]`;

  const params: unknown[] = [vectorLiteral, studentId, topK];
  let subjectFilter = "";

  if (subjectId) {
    params.push(subjectId);
    subjectFilter = `AND sub.id = $${params.length}`;
  }

  const rows = await query<SimilarChunkRow>(
    `SELECT
       te.topic_id,
       te.chunk_index,
       1 - (te.embedding <=> $1::vector) AS score,
       t.title                           AS topic_title,
       sub.name                          AS document_name,
       NULL::integer                     AS page_or_slide
     FROM topic_embeddings te
     JOIN topics t   ON t.id = te.topic_id
     JOIN subjects sub ON sub.id = t.subject_id
     WHERE sub.student_id = $2
       ${subjectFilter}
     ORDER BY te.embedding <=> $1::vector
     LIMIT $3`,
    params,
  );

  return rows.map((row) => ({
    topicId: row.topic_id,
    chunkIndex: row.chunk_index,
    score: Number(row.score),
    topicTitle: row.topic_title,
    documentName: row.document_name,
    pageOrSlide: row.page_or_slide,
  }));
}
