/**
 * Study Aid Generator Service — generates summaries, flashcards, concept maps,
 * viva question banks, and cross-subject concept links from student materials.
 *
 * Exports:
 *   generateSummary(studentId, subjectId, topicId?, options?)
 *   generateFlashcards(studentId, subjectId, topicId?, options?)
 *   generateConceptMap(studentId, subjectId, options?)
 *   generateVivaQuestions(studentId, subjectId, topicId?, options?)
 *   detectCrossSubjectLinks(studentId)
 */

import OpenAI from "openai";

import { env } from "../config/env.js";
import { query, withTransaction } from "../lib/database.js";
import { getAidsQueue } from "../lib/queue.js";
import { logger } from "../lib/logger.js";
import { AppError } from "../middleware/errorHandler.js";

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
// LLM stub
// ─────────────────────────────────────────────

const LLM_STUB =
  "[LLM_STUB] This is a placeholder. Set OPENAI_API_KEY to enable real AI responses.";

async function callLLM(systemPrompt: string, userMessage: string): Promise<string> {
  if (!env.OPENAI_API_KEY) {
    logger.debug("OPENAI_API_KEY not set — using LLM stub for aids");
    return LLM_STUB;
  }

  const response = await getOpenAI().chat.completions.create({
    model: env.OPENAI_CHAT_MODEL,
    max_tokens: env.LLM_MAX_TOKENS,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userMessage },
    ],
    temperature: 0.4,
  });

  return response.choices[0]?.message?.content ?? LLM_STUB;
}

// ─────────────────────────────────────────────
// DB row types
// ─────────────────────────────────────────────

interface TopicRow {
  id: string;
  title: string;
  content_chunks: Array<{ text: string; pageOrSlide?: number }> | null;
  topic_type: "theory" | "lab" | "practical";
}

interface SubjectRow {
  id: string;
  name: string;
  student_id: string;
}

interface StudyAidRow {
  id: string;
  student_id: string;
  subject_id: string;
  topic_id: string | null;
  aid_type: string;
  content: unknown;
  mode: string;
  created_at: string;
  updated_at: string;
}

// ─────────────────────────────────────────────
// Options
// ─────────────────────────────────────────────

export interface AidOptions {
  defer?: boolean;
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

async function getTopicsForSubject(subjectId: string, topicId?: string): Promise<TopicRow[]> {
  if (topicId) {
    return query<TopicRow>(
      `SELECT id, title, content_chunks, topic_type
       FROM topics
       WHERE id = $1 AND subject_id = $2`,
      [topicId, subjectId],
    );
  }
  return query<TopicRow>(
    `SELECT id, title, content_chunks, topic_type
     FROM topics
     WHERE subject_id = $1
     ORDER BY order_index ASC`,
    [subjectId],
  );
}

async function verifySubjectOwnership(studentId: string, subjectId: string): Promise<SubjectRow> {
  const rows = await query<SubjectRow>(
    "SELECT id, name, student_id FROM subjects WHERE id = $1 AND student_id = $2",
    [subjectId, studentId],
  );
  if (rows.length === 0) {
    throw new AppError(404, "SUBJECT_NOT_FOUND", "Subject not found");
  }
  return rows[0]!;
}

function extractChunkText(topic: TopicRow): string {
  if (!topic.content_chunks || !Array.isArray(topic.content_chunks)) {
    return topic.title;
  }
  const texts = topic.content_chunks.map((c) => c.text ?? "").filter(Boolean);
  return texts.length > 0 ? texts.join("\n\n") : topic.title;
}

async function storeAid(
  studentId: string,
  subjectId: string,
  topicId: string | null,
  aidType: string,
  content: unknown,
  mode: string = "theory",
): Promise<void> {
  await query(
    `INSERT INTO study_aids (student_id, subject_id, topic_id, aid_type, content, mode)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT DO NOTHING`,
    [studentId, subjectId, topicId, aidType, JSON.stringify(content), mode],
  );
}

async function getStoredAid(
  studentId: string,
  subjectId: string,
  aidType: string,
  topicId?: string,
): Promise<StudyAidRow[]> {
  if (topicId) {
    return query<StudyAidRow>(
      `SELECT * FROM study_aids
       WHERE student_id = $1 AND subject_id = $2 AND aid_type = $3 AND topic_id = $4
       ORDER BY created_at DESC`,
      [studentId, subjectId, aidType, topicId],
    );
  }
  return query<StudyAidRow>(
    `SELECT * FROM study_aids
     WHERE student_id = $1 AND subject_id = $2 AND aid_type = $3
     ORDER BY created_at DESC`,
    [studentId, subjectId, aidType],
  );
}

// ─────────────────────────────────────────────
// generateSummary (17.1)
// ─────────────────────────────────────────────

export interface TopicSummary {
  topicId: string;
  title: string;
  summary: string;
}

export interface SummaryResult {
  summaries: TopicSummary[];
}

export async function generateSummary(
  studentId: string,
  subjectId: string,
  topicId?: string,
  options: AidOptions = {},
): Promise<SummaryResult> {
  await verifySubjectOwnership(studentId, subjectId);

  if (options.defer) {
    const queue = getAidsQueue();
    await queue.add("generate-summary", { studentId, subjectId, topicId, aidType: "summary" });
    logger.info({ studentId, subjectId, topicId }, "Summary generation deferred to queue");
    return { summaries: [] };
  }

  const topics = await getTopicsForSubject(subjectId, topicId);
  if (topics.length === 0) {
    throw new AppError(404, "NO_TOPICS", "No topics found for this subject");
  }

  const summaries: TopicSummary[] = [];

  for (const topic of topics) {
    const content = extractChunkText(topic);

    const answer = await callLLM(
      "You are an academic study assistant. Summarize the following academic content concisely for a student. Focus on key concepts, definitions, and important points. Keep the summary to 3-5 sentences.",
      `Topic: ${topic.title}\n\nContent:\n${content}`,
    );

    const summary: TopicSummary = {
      topicId: topic.id,
      title: topic.title,
      summary: answer,
    };

    summaries.push(summary);

    await storeAid(studentId, subjectId, topic.id, "summary", summary, topic.topic_type);
  }

  logger.info({ studentId, subjectId, topicsProcessed: summaries.length }, "Summaries generated");

  return { summaries };
}

// ─────────────────────────────────────────────
// generateFlashcards (17.2)
// ─────────────────────────────────────────────

export interface Flashcard {
  topicId: string;
  front: string;
  back: string;
}

export interface FlashcardsResult {
  flashcards: Flashcard[];
}

export async function generateFlashcards(
  studentId: string,
  subjectId: string,
  topicId?: string,
  options: AidOptions = {},
): Promise<FlashcardsResult> {
  await verifySubjectOwnership(studentId, subjectId);

  if (options.defer) {
    const queue = getAidsQueue();
    await queue.add("generate-flashcards", { studentId, subjectId, topicId, aidType: "flashcards" });
    logger.info({ studentId, subjectId, topicId }, "Flashcard generation deferred to queue");
    return { flashcards: [] };
  }

  const topics = await getTopicsForSubject(subjectId, topicId);
  if (topics.length === 0) {
    throw new AppError(404, "NO_TOPICS", "No topics found for this subject");
  }

  const allFlashcards: Flashcard[] = [];

  for (const topic of topics) {
    const content = extractChunkText(topic);

    const answer = await callLLM(
      `You are an academic study assistant. Generate flashcards (question/answer pairs) for key terms and concepts from the following academic content. Generate at least 3 flashcards per topic. Return ONLY a JSON array in this exact format: [{"front": "question or term", "back": "answer or definition"}]. Do not include any other text.`,
      `Topic: ${topic.title}\n\nContent:\n${content}`,
    );

    let cards: Array<{ front: string; back: string }> = [];

    if (answer === LLM_STUB) {
      // Stub: generate 3 placeholder flashcards
      cards = [
        { front: `What is ${topic.title}?`, back: LLM_STUB },
        { front: `Define the key concept in ${topic.title}`, back: LLM_STUB },
        { front: `What are the main points of ${topic.title}?`, back: LLM_STUB },
      ];
    } else {
      try {
        // Extract JSON from the response (handle markdown code blocks)
        const jsonMatch = answer.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          cards = JSON.parse(jsonMatch[0]) as Array<{ front: string; back: string }>;
        }
      } catch {
        logger.warn({ topicId: topic.id }, "Failed to parse flashcard JSON from LLM");
        cards = [{ front: topic.title, back: answer }];
      }
    }

    const topicFlashcards: Flashcard[] = cards.map((c) => ({
      topicId: topic.id,
      front: c.front,
      back: c.back,
    }));

    allFlashcards.push(...topicFlashcards);

    await storeAid(studentId, subjectId, topic.id, "flashcards", topicFlashcards, topic.topic_type);
  }

  logger.info(
    { studentId, subjectId, flashcardsGenerated: allFlashcards.length },
    "Flashcards generated",
  );

  return { flashcards: allFlashcards };
}

// ─────────────────────────────────────────────
// generateConceptMap (17.3)
// ─────────────────────────────────────────────

export interface ConceptNode {
  id: string;
  label: string;
}

export interface ConceptEdge {
  from: string;
  to: string;
  label: string;
}

export interface ConceptMapResult {
  nodes: ConceptNode[];
  edges: ConceptEdge[];
}

export async function generateConceptMap(
  studentId: string,
  subjectId: string,
  options: AidOptions = {},
): Promise<ConceptMapResult> {
  await verifySubjectOwnership(studentId, subjectId);

  if (options.defer) {
    const queue = getAidsQueue();
    await queue.add("generate-concept-map", { studentId, subjectId, aidType: "concept_map" });
    logger.info({ studentId, subjectId }, "Concept map generation deferred to queue");
    return { nodes: [], edges: [] };
  }

  const topics = await getTopicsForSubject(subjectId);
  if (topics.length === 0) {
    throw new AppError(404, "NO_TOPICS", "No topics found for this subject");
  }

  const topicList = topics.map((t) => `- ${t.title}`).join("\n");

  const answer = await callLLM(
    `You are an academic study assistant. Identify relationships between topics and return as JSON with this exact format: {"relationships": [{"from": "topic name", "to": "topic name", "relationship": "relationship description"}]}. Only include meaningful academic relationships. Do not include any other text.`,
    `Topics:\n${topicList}`,
  );

  // Build nodes from topics
  const nodes: ConceptNode[] = topics.map((t) => ({
    id: t.id,
    label: t.title,
  }));

  const edges: ConceptEdge[] = [];

  if (answer !== LLM_STUB) {
    try {
      const jsonMatch = answer.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as {
          relationships: Array<{ from: string; to: string; relationship: string }>;
        };

        for (const rel of parsed.relationships ?? []) {
          const fromTopic = topics.find(
            (t) => t.title.toLowerCase() === rel.from.toLowerCase(),
          );
          const toTopic = topics.find(
            (t) => t.title.toLowerCase() === rel.to.toLowerCase(),
          );

          if (fromTopic && toTopic) {
            edges.push({
              from: fromTopic.id,
              to: toTopic.id,
              label: rel.relationship,
            });
          }
        }
      }
    } catch {
      logger.warn({ subjectId }, "Failed to parse concept map JSON from LLM");
    }
  }

  const conceptMap: ConceptMapResult = { nodes, edges };

  await storeAid(studentId, subjectId, null, "concept_map", conceptMap);

  logger.info(
    { studentId, subjectId, nodes: nodes.length, edges: edges.length },
    "Concept map generated",
  );

  return conceptMap;
}

// ─────────────────────────────────────────────
// generateVivaQuestions (17.4)
// ─────────────────────────────────────────────

export interface VivaQuestion {
  topicId: string;
  question: string;
  expectedAnswer: string;
  difficulty: "easy" | "medium" | "hard";
}

export interface VivaQuestionsResult {
  questions: VivaQuestion[];
}

export async function generateVivaQuestions(
  studentId: string,
  subjectId: string,
  topicId?: string,
  options: AidOptions = {},
): Promise<VivaQuestionsResult> {
  await verifySubjectOwnership(studentId, subjectId);

  if (options.defer) {
    const queue = getAidsQueue();
    await queue.add("generate-viva", { studentId, subjectId, topicId, aidType: "viva_questions" });
    logger.info({ studentId, subjectId, topicId }, "Viva question generation deferred to queue");
    return { questions: [] };
  }

  const topics = await getTopicsForSubject(subjectId, topicId);
  if (topics.length === 0) {
    throw new AppError(404, "NO_TOPICS", "No topics found for this subject");
  }

  const allQuestions: VivaQuestion[] = [];

  for (const topic of topics) {
    const content = extractChunkText(topic);

    const answer = await callLLM(
      `You are an academic examiner. Generate viva voce questions for the following academic content. Generate at least 10 questions per topic with varying difficulty. Return ONLY a JSON array in this exact format: [{"question": "question text", "expectedAnswer": "expected answer", "difficulty": "easy|medium|hard"}]. Do not include any other text.`,
      `Topic: ${topic.title}\n\nContent:\n${content}`,
    );

    let questions: Array<{ question: string; expectedAnswer: string; difficulty: string }> = [];

    if (answer === LLM_STUB) {
      // Stub: generate 10 placeholder questions
      questions = Array.from({ length: 10 }, (_, i) => ({
        question: `Question ${i + 1} about ${topic.title}?`,
        expectedAnswer: LLM_STUB,
        difficulty: i < 4 ? "easy" : i < 7 ? "medium" : "hard",
      }));
    } else {
      try {
        const jsonMatch = answer.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          questions = JSON.parse(jsonMatch[0]) as Array<{
            question: string;
            expectedAnswer: string;
            difficulty: string;
          }>;
        }
      } catch {
        logger.warn({ topicId: topic.id }, "Failed to parse viva questions JSON from LLM");
        questions = [{ question: topic.title, expectedAnswer: answer, difficulty: "medium" }];
      }
    }

    const topicQuestions: VivaQuestion[] = questions.map((q) => ({
      topicId: topic.id,
      question: q.question,
      expectedAnswer: q.expectedAnswer,
      difficulty: (["easy", "medium", "hard"].includes(q.difficulty)
        ? q.difficulty
        : "medium") as "easy" | "medium" | "hard",
    }));

    allQuestions.push(...topicQuestions);

    await storeAid(
      studentId,
      subjectId,
      topic.id,
      "viva_questions",
      topicQuestions,
      topic.topic_type,
    );
  }

  logger.info(
    { studentId, subjectId, questionsGenerated: allQuestions.length },
    "Viva questions generated",
  );

  return { questions: allQuestions };
}

// ─────────────────────────────────────────────
// detectCrossSubjectLinks (17.5)
// ─────────────────────────────────────────────

export interface CrossSubjectLink {
  concept: string;
  subjects: Array<{
    subjectId: string;
    subjectName: string;
    topicId: string;
    topicTitle: string;
  }>;
}

export interface CrossSubjectLinksResult {
  links: CrossSubjectLink[];
}

export async function detectCrossSubjectLinks(
  studentId: string,
): Promise<CrossSubjectLinksResult> {
  // Fetch all subjects and their topics for this student
  const rows = await query<{
    subject_id: string;
    subject_name: string;
    topic_id: string;
    topic_title: string;
  }>(
    `SELECT s.id AS subject_id, s.name AS subject_name, t.id AS topic_id, t.title AS topic_title
     FROM subjects s
     JOIN topics t ON t.subject_id = s.id
     WHERE s.student_id = $1
     ORDER BY s.id, t.order_index`,
    [studentId],
  );

  if (rows.length === 0) {
    return { links: [] };
  }

  // Group by subject
  const subjectMap = new Map<
    string,
    { name: string; topics: Array<{ id: string; title: string }> }
  >();

  for (const row of rows) {
    if (!subjectMap.has(row.subject_id)) {
      subjectMap.set(row.subject_id, { name: row.subject_name, topics: [] });
    }
    subjectMap.get(row.subject_id)!.topics.push({
      id: row.topic_id,
      title: row.topic_title,
    });
  }

  const subjects = Array.from(subjectMap.entries()).map(([id, data]) => ({
    id,
    name: data.name,
    topics: data.topics,
  }));

  // Use keyword overlap to find shared concepts (no LLM needed)
  const conceptLinks = new Map<
    string,
    Array<{ subjectId: string; subjectName: string; topicId: string; topicTitle: string }>
  >();

  // Extract significant keywords from topic titles (words > 4 chars, not stop words)
  const stopWords = new Set([
    "with", "from", "that", "this", "have", "will", "been", "were", "they",
    "their", "about", "which", "when", "what", "into", "more", "also", "some",
    "than", "then", "each", "both", "such", "very", "just", "over", "after",
    "before", "between", "through", "during", "under", "while",
  ]);

  function extractKeywords(title: string): string[] {
    return title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 4 && !stopWords.has(w));
  }

  // For each keyword, track which (subject, topic) pairs mention it
  const keywordIndex = new Map<
    string,
    Array<{ subjectId: string; subjectName: string; topicId: string; topicTitle: string }>
  >();

  for (const subject of subjects) {
    for (const topic of subject.topics) {
      const keywords = extractKeywords(topic.title);
      for (const kw of keywords) {
        if (!keywordIndex.has(kw)) {
          keywordIndex.set(kw, []);
        }
        keywordIndex.get(kw)!.push({
          subjectId: subject.id,
          subjectName: subject.name,
          topicId: topic.id,
          topicTitle: topic.title,
        });
      }
    }
  }

  // Keep only keywords that appear in ≥2 different subjects
  for (const [keyword, occurrences] of keywordIndex.entries()) {
    const uniqueSubjects = new Set(occurrences.map((o) => o.subjectId));
    if (uniqueSubjects.size >= 2) {
      // Deduplicate by topicId
      const seen = new Set<string>();
      const deduped = occurrences.filter((o) => {
        if (seen.has(o.topicId)) return false;
        seen.add(o.topicId);
        return true;
      });
      conceptLinks.set(keyword, deduped);
    }
  }

  const links: CrossSubjectLink[] = Array.from(conceptLinks.entries()).map(
    ([concept, subjects]) => ({ concept, subjects }),
  );

  logger.info({ studentId, linksFound: links.length }, "Cross-subject links detected");

  return { links };
}

// ─────────────────────────────────────────────
// getStoredAids — retrieve previously generated aids
// ─────────────────────────────────────────────

export async function getStoredAids(
  studentId: string,
  subjectId: string,
  aidType: string,
  topicId?: string,
): Promise<StudyAidRow[]> {
  await verifySubjectOwnership(studentId, subjectId);
  return getStoredAid(studentId, subjectId, aidType, topicId);
}
