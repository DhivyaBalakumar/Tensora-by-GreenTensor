/**
 * RAG Engine Service — answers student questions using their uploaded materials
 * as the knowledge base via retrieval-augmented generation.
 *
 * Exports:
 *   queryRag(studentId, question, subjectId?, sessionId?)
 *   simplifyExplanation(studentId, concept, subjectId?)
 */

import OpenAI from "openai";

import { env } from "../config/env.js";
import { embedText, searchSimilarChunks } from "../lib/embeddings.js";
import { logger } from "../lib/logger.js";
import type { SimilarChunk } from "../lib/embeddings.js";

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
// Types
// ─────────────────────────────────────────────

export interface Citation {
  documentId: string;
  documentName: string;
  pageOrSlide: number | null;
  excerpt: string;
}

export interface RAGResponse {
  answer: string;
  citations: Citation[];
  confidence: number;
  tokensUsed: number;
  foundInMaterials: boolean;
}

// ─────────────────────────────────────────────
// LLM stub
// ─────────────────────────────────────────────

const LLM_STUB_ANSWER =
  "[LLM_STUB] This is a placeholder answer. Set OPENAI_API_KEY to enable real AI responses.";

// ─────────────────────────────────────────────
// callLLM — chat completion with stub fallback
// ─────────────────────────────────────────────

interface LLMResult {
  answer: string;
  tokensUsed: number;
}

async function callLLM(systemPrompt: string, userMessage: string): Promise<LLMResult> {
  if (!env.OPENAI_API_KEY) {
    logger.debug("OPENAI_API_KEY not set — using LLM stub");
    return { answer: LLM_STUB_ANSWER, tokensUsed: 0 };
  }

  const response = await getOpenAI().chat.completions.create({
    model: env.OPENAI_CHAT_MODEL,
    max_tokens: env.LLM_MAX_TOKENS,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userMessage },
    ],
    temperature: 0.3,
  });

  const answer = response.choices[0]?.message?.content ?? LLM_STUB_ANSWER;
  const tokensUsed = response.usage?.total_tokens ?? 0;

  return { answer, tokensUsed };
}

// ─────────────────────────────────────────────
// buildContext — format retrieved chunks as context
// ─────────────────────────────────────────────

function buildContext(chunks: SimilarChunk[]): string {
  return chunks
    .map(
      (c, i) =>
        `[Source ${i + 1}: ${c.documentName} — ${c.topicTitle}${c.pageOrSlide != null ? `, page/slide ${c.pageOrSlide}` : ""}]\n${c.topicTitle}`,
    )
    .join("\n\n");
}

// ─────────────────────────────────────────────
// queryRag
// ─────────────────────────────────────────────

/**
 * Answer a student question using RAG over their uploaded materials.
 */
export async function queryRag(
  studentId: string,
  question: string,
  subjectId?: string,
  _sessionId?: string,
): Promise<RAGResponse> {
  // 1. Embed the question
  const { embedding: queryEmbedding } = await embedText(question);

  // 2. Search similar chunks
  const chunks = await searchSimilarChunks(
    queryEmbedding,
    studentId,
    subjectId,
    env.RAG_TOP_K,
  );

  // 3. Handle no results
  if (chunks.length === 0) {
    logger.info({ studentId, question }, "RAG: no relevant chunks found");
    return {
      answer:
        "I couldn't find relevant information in your uploaded materials to answer this question. Please make sure you have uploaded study materials for this subject.",
      foundInMaterials: false,
      citations: [],
      confidence: 0,
      tokensUsed: 0,
    };
  }

  // 4. Build augmented prompt
  const context = buildContext(chunks);

  const systemPrompt = `You are an academic study assistant for a student. Answer questions based ONLY on the provided study materials context. If the answer is not in the context, say so clearly. Be concise and accurate.

Study Materials Context:
${context}`;

  // 5. Call LLM
  const { answer, tokensUsed } = await callLLM(systemPrompt, question);

  // 6. Build citations
  const citations: Citation[] = chunks.map((c) => ({
    documentId: c.topicId,
    documentName: c.documentName,
    pageOrSlide: c.pageOrSlide,
    excerpt: c.topicTitle,
  }));

  // 7. Estimate confidence from top chunk score
  const confidence = Math.min(1, Math.max(0, chunks[0]?.score ?? 0));

  logger.info(
    { studentId, question, chunksUsed: chunks.length, tokensUsed },
    "RAG query completed",
  );

  return {
    answer,
    citations,
    confidence,
    tokensUsed,
    foundInMaterials: true,
  };
}

// ─────────────────────────────────────────────
// simplifyExplanation
// ─────────────────────────────────────────────

/**
 * Re-generate an explanation at a simpler level using RAG context.
 */
export async function simplifyExplanation(
  studentId: string,
  concept: string,
  subjectId?: string,
): Promise<RAGResponse> {
  const simplifiedQuestion = `Explain this in simpler terms: ${concept}`;

  // Embed the concept
  const { embedding: queryEmbedding } = await embedText(concept);

  // Search similar chunks
  const chunks = await searchSimilarChunks(
    queryEmbedding,
    studentId,
    subjectId,
    env.RAG_TOP_K,
  );

  if (chunks.length === 0) {
    return {
      answer:
        "I couldn't find relevant information in your uploaded materials to simplify this concept.",
      foundInMaterials: false,
      citations: [],
      confidence: 0,
      tokensUsed: 0,
    };
  }

  const context = buildContext(chunks);

  const systemPrompt = `You are an academic study assistant. Explain concepts in very simple, easy-to-understand language suitable for a student who is struggling with the topic. Use analogies and plain language. Base your explanation on the provided study materials.

Study Materials Context:
${context}`;

  const { answer, tokensUsed } = await callLLM(systemPrompt, simplifiedQuestion);

  const citations: Citation[] = chunks.map((c) => ({
    documentId: c.topicId,
    documentName: c.documentName,
    pageOrSlide: c.pageOrSlide,
    excerpt: c.topicTitle,
  }));

  const confidence = Math.min(1, Math.max(0, chunks[0]?.score ?? 0));

  logger.info(
    { studentId, concept, chunksUsed: chunks.length, tokensUsed },
    "Simplify explanation completed",
  );

  return {
    answer,
    citations,
    confidence,
    tokensUsed,
    foundInMaterials: true,
  };
}
