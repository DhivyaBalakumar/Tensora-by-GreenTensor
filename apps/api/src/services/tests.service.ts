/**
 * Tests Service — practice tests, mock tests, scoring, confidence updates,
 * spaced repetition, predicted questions, weak topics, and due reviews.
 */

import OpenAI from "openai";

import { env } from "../config/env.js";
import { query, withTransaction } from "../lib/database.js";
import { logger } from "../lib/logger.js";
import { AppError } from "../middleware/errorHandler.js";
import {
  updateConfidenceScore,
  sm2,
  targetDifficulty,
  isWeakTopic,
} from "../lib/confidenceAlgorithm.js";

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
// DB row types
// ─────────────────────────────────────────────

interface TopicRow {
  id: string;
  title: string;
  subject_id: string;
}

interface ConfidenceRow {
  topic_id: string;
  score: number;
}

interface TestRow {
  id: string;
  student_id: string;
  subject_id: string;
  test_type: "practice" | "mock";
  duration_mins: number | null;
  status: "pending" | "active" | "submitted" | "scored";
  started_at: string | null;
  submitted_at: string | null;
  score_pct: number | null;
}

interface TestQuestionRow {
  id: string;
  test_id: string;
  topic_id: string;
  question_text: string;
  options: string[] | null;
  correct_answer: string;
  explanation: string;
  difficulty: number;
  student_answer: string | null;
  is_correct: boolean | null;
}

interface SpacedRepRow {
  topic_id: string;
  repetitions: number;
  ease_factor: number;
  interval_days: number;
}

// ─────────────────────────────────────────────
// LLM question generation
// ─────────────────────────────────────────────

interface GeneratedQuestion {
  questionText: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  difficulty: number;
}

async function generateQuestion(
  topicTitle: string,
  confidenceScore: number,
): Promise<GeneratedQuestion> {
  const difficulty = targetDifficulty(confidenceScore);

  if (!env.OPENAI_API_KEY) {
    return {
      questionText: `What is the key concept of "${topicTitle}"?`,
      options: ["Option A (correct)", "Option B", "Option C", "Option D"],
      correctAnswer: "Option A (correct)",
      explanation: "[LLM_STUB] Set OPENAI_API_KEY for real questions.",
      difficulty,
    };
  }

  try {
    const openai = getOpenAI();
    const prompt = `Generate a multiple choice question for the topic '${topicTitle}'. Return JSON: {questionText: string, options: [4 strings], correctAnswer: string (must match one option exactly), explanation: string}`;

    const response = await openai.chat.completions.create({
      model: env.OPENAI_CHAT_MODEL,
      max_tokens: 500,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.7,
    });

    const raw = response.choices[0]?.message?.content ?? "";
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as {
        questionText: string;
        options: string[];
        correctAnswer: string;
        explanation: string;
      };
      return {
        questionText: parsed.questionText,
        options: parsed.options,
        correctAnswer: parsed.correctAnswer,
        explanation: parsed.explanation,
        difficulty,
      };
    }
  } catch (err) {
    logger.warn({ err, topicTitle }, "LLM question generation failed, using stub");
  }

  return {
    questionText: `What is the key concept of "${topicTitle}"?`,
    options: ["Option A (correct)", "Option B", "Option C", "Option D"],
    correctAnswer: "Option A (correct)",
    explanation: "[LLM_STUB] Set OPENAI_API_KEY for real questions.",
    difficulty,
  };
}

// ─────────────────────────────────────────────
// generatePracticeTest
// ─────────────────────────────────────────────

export interface TestQuestion {
  id: string;
  questionText: string;
  options: string[];
  topicId: string;
  difficulty: number;
}

export interface GenerateTestResult {
  testId: string;
  questions: TestQuestion[];
}

export async function generatePracticeTest(
  studentId: string,
  subjectId: string,
  topicId?: string,
): Promise<GenerateTestResult> {
  // Verify subject ownership
  const subjects = await query<{ id: string; name: string }>(
    "SELECT id, name FROM subjects WHERE id = $1 AND student_id = $2",
    [subjectId, studentId],
  );
  if (subjects.length === 0) {
    throw new AppError(404, "SUBJECT_NOT_FOUND", "Subject not found");
  }

  // Fetch topics (filtered by topicId if given, else all for subject, max 30)
  let topics: TopicRow[];
  if (topicId) {
    topics = await query<TopicRow>(
      "SELECT id, title, subject_id FROM topics WHERE id = $1 AND subject_id = $2",
      [topicId, subjectId],
    );
  } else {
    topics = await query<TopicRow>(
      "SELECT id, title, subject_id FROM topics WHERE subject_id = $1 ORDER BY order_index ASC LIMIT 30",
      [subjectId],
    );
  }

  if (topics.length === 0) {
    throw new AppError(404, "NO_TOPICS", "No topics found for this subject");
  }

  // Clamp to 5–30 questions
  const selectedTopics = topics.slice(0, 30);
  if (selectedTopics.length < 5) {
    // Pad by repeating topics if fewer than 5
    while (selectedTopics.length < 5) {
      selectedTopics.push(selectedTopics[selectedTopics.length % topics.length]!);
    }
  }

  // Fetch confidence scores for those topics
  const topicIds = [...new Set(selectedTopics.map((t) => t.id))];
  const confidenceRows = await query<ConfidenceRow>(
    `SELECT topic_id, score FROM confidence_scores WHERE student_id = $1 AND topic_id = ANY($2::uuid[])`,
    [studentId, topicIds],
  );
  const confidenceMap = new Map<string, number>(
    confidenceRows.map((r) => [r.topic_id, r.score]),
  );

  return withTransaction(async (client) => {
    // Insert test
    const testRows = await client.query<TestRow>(
      `INSERT INTO tests (student_id, subject_id, test_type, status, started_at)
       VALUES ($1, $2, 'practice', 'active', now())
       RETURNING id, student_id, subject_id, test_type, duration_mins, status, started_at::text, submitted_at::text, score_pct`,
      [studentId, subjectId],
    );
    const test = testRows.rows[0];
    if (!test) throw new AppError(500, "TEST_CREATION_FAILED", "Failed to create test");

    const questions: TestQuestion[] = [];

    for (const topic of selectedTopics) {
      const score = confidenceMap.get(topic.id) ?? 0;
      const generated = await generateQuestion(topic.title, score);

      const qRows = await client.query<TestQuestionRow>(
        `INSERT INTO test_questions (test_id, topic_id, question_text, options, correct_answer, explanation, difficulty)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, test_id, topic_id, question_text, options, correct_answer, explanation, difficulty, student_answer, is_correct`,
        [
          test.id,
          topic.id,
          generated.questionText,
          JSON.stringify(generated.options),
          generated.correctAnswer,
          generated.explanation,
          generated.difficulty,
        ],
      );
      const q = qRows.rows[0];
      if (q) {
        questions.push({
          id: q.id,
          questionText: q.question_text,
          options: generated.options,
          topicId: q.topic_id,
          difficulty: q.difficulty,
        });
      }
    }

    logger.info({ studentId, subjectId, testId: test.id, questionCount: questions.length }, "Practice test generated");
    return { testId: test.id, questions };
  });
}

// ─────────────────────────────────────────────
// generateMockTest
// ─────────────────────────────────────────────

export async function generateMockTest(
  studentId: string,
  subjectId: string,
  durationMins: number,
): Promise<GenerateTestResult> {
  if (durationMins < 30 || durationMins > 180) {
    throw new AppError(422, "INVALID_DURATION", "durationMins must be between 30 and 180");
  }

  const subjects = await query<{ id: string; name: string }>(
    "SELECT id, name FROM subjects WHERE id = $1 AND student_id = $2",
    [subjectId, studentId],
  );
  if (subjects.length === 0) {
    throw new AppError(404, "SUBJECT_NOT_FOUND", "Subject not found");
  }

  // Fetch ALL topics for subject (no max cap for mock)
  const topics = await query<TopicRow>(
    "SELECT id, title, subject_id FROM topics WHERE subject_id = $1 ORDER BY order_index ASC",
    [subjectId],
  );

  if (topics.length === 0) {
    throw new AppError(404, "NO_TOPICS", "No topics found for this subject");
  }

  // Fetch confidence scores
  const topicIds = topics.map((t) => t.id);
  const confidenceRows = await query<ConfidenceRow>(
    `SELECT topic_id, score FROM confidence_scores WHERE student_id = $1 AND topic_id = ANY($2::uuid[])`,
    [studentId, topicIds],
  );
  const confidenceMap = new Map<string, number>(
    confidenceRows.map((r) => [r.topic_id, r.score]),
  );

  return withTransaction(async (client) => {
    const testRows = await client.query<TestRow>(
      `INSERT INTO tests (student_id, subject_id, test_type, duration_mins, status, started_at)
       VALUES ($1, $2, 'mock', $3, 'active', now())
       RETURNING id, student_id, subject_id, test_type, duration_mins, status, started_at::text, submitted_at::text, score_pct`,
      [studentId, subjectId, durationMins],
    );
    const test = testRows.rows[0];
    if (!test) throw new AppError(500, "TEST_CREATION_FAILED", "Failed to create test");

    const questions: TestQuestion[] = [];

    for (const topic of topics) {
      const score = confidenceMap.get(topic.id) ?? 0;
      const generated = await generateQuestion(topic.title, score);

      const qRows = await client.query<TestQuestionRow>(
        `INSERT INTO test_questions (test_id, topic_id, question_text, options, correct_answer, explanation, difficulty)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, test_id, topic_id, question_text, options, correct_answer, explanation, difficulty, student_answer, is_correct`,
        [
          test.id,
          topic.id,
          generated.questionText,
          JSON.stringify(generated.options),
          generated.correctAnswer,
          generated.explanation,
          generated.difficulty,
        ],
      );
      const q = qRows.rows[0];
      if (q) {
        questions.push({
          id: q.id,
          questionText: q.question_text,
          options: generated.options,
          topicId: q.topic_id,
          difficulty: q.difficulty,
        });
      }
    }

    logger.info({ studentId, subjectId, testId: test.id, questionCount: questions.length, durationMins }, "Mock test generated");
    return { testId: test.id, questions };
  });
}

// ─────────────────────────────────────────────
// submitTest
// ─────────────────────────────────────────────

export interface SubmitAnswer {
  questionId: string;
  answer: string;
}

export interface SubmitResult {
  testId: string;
  scorePct: number;
  results: Array<{
    questionId: string;
    isCorrect: boolean;
    correctAnswer: string;
    explanation: string;
  }>;
}

export async function submitTest(
  studentId: string,
  testId: string,
  answers: SubmitAnswer[],
): Promise<SubmitResult> {
  // Verify test belongs to student and is active
  const tests = await query<TestRow>(
    "SELECT id, student_id, subject_id, test_type, status FROM tests WHERE id = $1 AND student_id = $2",
    [testId, studentId],
  );
  const test = tests[0];
  if (!test) {
    throw new AppError(404, "TEST_NOT_FOUND", "Test not found");
  }
  if (test.status !== "active") {
    throw new AppError(422, "TEST_NOT_ACTIVE", "Test is not in active status");
  }

  // Fetch all questions for this test
  const questions = await query<TestQuestionRow>(
    "SELECT id, topic_id, question_text, options, correct_answer, explanation, difficulty FROM test_questions WHERE test_id = $1",
    [testId],
  );

  if (questions.length === 0) {
    throw new AppError(404, "NO_QUESTIONS", "No questions found for this test");
  }

  // Build answer map
  const answerMap = new Map<string, string>(
    answers.map((a) => [a.questionId, a.answer]),
  );

  // Score each question
  const results: SubmitResult["results"] = [];
  let correctCount = 0;

  await withTransaction(async (client) => {
    for (const q of questions) {
      const studentAnswer = answerMap.get(q.id) ?? "";
      const isCorrect =
        studentAnswer.trim().toLowerCase() === q.correct_answer.trim().toLowerCase();

      if (isCorrect) correctCount++;

      await client.query(
        "UPDATE test_questions SET student_answer = $1, is_correct = $2 WHERE id = $3",
        [studentAnswer || null, isCorrect, q.id],
      );

      results.push({
        questionId: q.id,
        isCorrect,
        correctAnswer: q.correct_answer,
        explanation: q.explanation,
      });
    }

    const scorePct = questions.length > 0 ? (correctCount / questions.length) * 100 : 0;
    const roundedScore = Math.round(scorePct * 100) / 100;

    await client.query(
      `UPDATE tests SET status = 'scored', submitted_at = now(), score_pct = $1 WHERE id = $2`,
      [roundedScore, testId],
    );
  });

  const scorePct = questions.length > 0 ? Math.round((correctCount / questions.length) * 10000) / 100 : 0;

  // Update confidence scores asynchronously (fire and forget with error logging)
  updateConfidenceScores(studentId, testId).catch((err) => {
    logger.error({ err, studentId, testId }, "Failed to update confidence scores after test submission");
  });

  logger.info({ studentId, testId, scorePct, correctCount, total: questions.length }, "Test submitted and scored");

  return { testId, scorePct, results };
}

// ─────────────────────────────────────────────
// autoSubmitExpiredTest
// ─────────────────────────────────────────────

export async function autoSubmitExpiredTest(testId: string): Promise<SubmitResult> {
  const tests = await query<TestRow>(
    "SELECT id, student_id, status FROM tests WHERE id = $1",
    [testId],
  );
  const test = tests[0];
  if (!test) {
    throw new AppError(404, "TEST_NOT_FOUND", "Test not found");
  }
  if (test.status !== "active") {
    throw new AppError(422, "TEST_NOT_ACTIVE", "Test is not active");
  }

  // Submit with empty answers for unanswered questions
  return submitTest(test.student_id, testId, []);
}

// ─────────────────────────────────────────────
// updateConfidenceScores (internal)
// ─────────────────────────────────────────────

export async function updateConfidenceScores(
  studentId: string,
  testId: string,
): Promise<void> {
  // Fetch all scored questions for this test
  const questions = await query<TestQuestionRow>(
    "SELECT id, topic_id, is_correct FROM test_questions WHERE test_id = $1",
    [testId],
  );

  if (questions.length === 0) return;

  // Group by topicId
  const topicGroups = new Map<string, { correct: number; total: number }>();
  for (const q of questions) {
    const existing = topicGroups.get(q.topic_id) ?? { correct: 0, total: 0 };
    existing.total++;
    if (q.is_correct) existing.correct++;
    topicGroups.set(q.topic_id, existing);
  }

  const topicIds = [...topicGroups.keys()];

  // Fetch existing confidence scores
  const existingScores = await query<ConfidenceRow>(
    `SELECT topic_id, score FROM confidence_scores WHERE student_id = $1 AND topic_id = ANY($2::uuid[])`,
    [studentId, topicIds],
  );
  const scoreMap = new Map<string, number>(
    existingScores.map((r) => [r.topic_id, r.score]),
  );

  // Fetch existing spaced repetition state
  const existingSR = await query<SpacedRepRow>(
    `SELECT topic_id, repetitions, ease_factor, interval_days FROM spaced_repetition_schedule WHERE student_id = $1 AND topic_id = ANY($2::uuid[])`,
    [studentId, topicIds],
  );
  const srMap = new Map<string, SpacedRepRow>(
    existingSR.map((r) => [r.topic_id, r]),
  );

  for (const [topicId, stats] of topicGroups) {
    const oldScore = scoreMap.get(topicId) ?? 0;
    const newScore = updateConfidenceScore(oldScore, stats.correct, stats.total);

    // Upsert confidence score
    await query(
      `INSERT INTO confidence_scores (student_id, topic_id, score, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (student_id, topic_id) DO UPDATE SET score = $3, updated_at = now()`,
      [studentId, topicId, newScore],
    );

    // SM-2 quality = round(correctRatio * 5)
    const correctRatio = stats.total > 0 ? stats.correct / stats.total : 0;
    const quality = Math.round(correctRatio * 5);

    const sr = srMap.get(topicId);
    const { repetitions, easeFactor, intervalDays, nextReviewAt } = sm2(
      sr?.repetitions ?? 0,
      sr?.ease_factor ?? 2.5,
      sr?.interval_days ?? 1,
      quality,
    );

    // Upsert spaced repetition schedule
    await query(
      `INSERT INTO spaced_repetition_schedule (student_id, topic_id, next_review_at, interval_days, ease_factor, repetitions)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (student_id, topic_id) DO UPDATE SET next_review_at = $3, interval_days = $4, ease_factor = $5, repetitions = $6`,
      [studentId, topicId, nextReviewAt.toISOString(), intervalDays, easeFactor, repetitions],
    );
  }

  logger.info({ studentId, testId, topicsUpdated: topicGroups.size }, "Confidence scores updated");
}

// ─────────────────────────────────────────────
// getTestResults
// ─────────────────────────────────────────────

export interface TestResultsResponse {
  testId: string;
  testType: string;
  status: string;
  scorePct: number | null;
  submittedAt: string | null;
  questions: Array<{
    id: string;
    topicId: string;
    questionText: string;
    options: string[] | null;
    correctAnswer: string;
    explanation: string;
    difficulty: number;
    studentAnswer: string | null;
    isCorrect: boolean | null;
  }>;
}

export async function getTestResults(
  studentId: string,
  testId: string,
): Promise<TestResultsResponse> {
  const tests = await query<TestRow>(
    "SELECT id, student_id, subject_id, test_type, status, score_pct, submitted_at FROM tests WHERE id = $1 AND student_id = $2",
    [testId, studentId],
  );
  const test = tests[0];
  if (!test) {
    throw new AppError(404, "TEST_NOT_FOUND", "Test not found");
  }

  const questions = await query<TestQuestionRow>(
    "SELECT id, topic_id, question_text, options, correct_answer, explanation, difficulty, student_answer, is_correct FROM test_questions WHERE test_id = $1 ORDER BY id",
    [testId],
  );

  return {
    testId: test.id,
    testType: test.test_type,
    status: test.status,
    scorePct: test.score_pct,
    submittedAt: test.submitted_at,
    questions: questions.map((q) => ({
      id: q.id,
      topicId: q.topic_id,
      questionText: q.question_text,
      options: q.options,
      correctAnswer: q.correct_answer,
      explanation: q.explanation,
      difficulty: q.difficulty,
      studentAnswer: q.student_answer,
      isCorrect: q.is_correct,
    })),
  };
}

// ─────────────────────────────────────────────
// generatePredictedQuestions
// ─────────────────────────────────────────────

export interface PredictedQuestion {
  questionText: string;
  topicId: string;
  topicTitle: string;
  rationale: string;
}

export async function generatePredictedQuestions(
  studentId: string,
  subjectId: string,
): Promise<{ questions: PredictedQuestion[] }> {
  // Require >= 2 scored practice tests for subject
  const scoredTests = await query<{ id: string }>(
    `SELECT id FROM tests WHERE student_id = $1 AND subject_id = $2 AND test_type = 'practice' AND status = 'scored'`,
    [studentId, subjectId],
  );

  if (scoredTests.length < 2) {
    throw new AppError(
      422,
      "INSUFFICIENT_TESTS",
      "At least 2 scored practice tests are required to generate predicted questions",
    );
  }

  // Find topics with most incorrect answers
  const testIds = scoredTests.map((t) => t.id);
  const weakTopicRows = await query<{ topic_id: string; topic_title: string; incorrect_count: number }>(
    `SELECT tq.topic_id, t.title AS topic_title, COUNT(*) FILTER (WHERE tq.is_correct = false) AS incorrect_count
     FROM test_questions tq
     JOIN topics t ON t.id = tq.topic_id
     WHERE tq.test_id = ANY($1::uuid[])
     GROUP BY tq.topic_id, t.title
     ORDER BY incorrect_count DESC
     LIMIT 10`,
    [testIds],
  );

  if (weakTopicRows.length === 0) {
    return { questions: [] };
  }

  const questions: PredictedQuestion[] = [];

  for (const row of weakTopicRows) {
    const generated = await generateQuestion(row.topic_title, 0);
    questions.push({
      questionText: generated.questionText,
      topicId: row.topic_id,
      topicTitle: row.topic_title,
      rationale: `This topic had ${row.incorrect_count} incorrect answer(s) in your practice tests.`,
    });
  }

  logger.info({ studentId, subjectId, questionCount: questions.length }, "Predicted questions generated");
  return { questions };
}

// ─────────────────────────────────────────────
// getWeakTopics
// ─────────────────────────────────────────────

export interface WeakTopic {
  topicId: string;
  topicTitle: string;
  subjectId: string;
  subjectName: string;
  score: number;
}

export async function getWeakTopics(
  studentId: string,
  subjectId?: string,
): Promise<{ weakTopics: WeakTopic[] }> {
  let sql: string;
  let params: unknown[];

  if (subjectId) {
    sql = `SELECT cs.topic_id, t.title AS topic_title, s.id AS subject_id, s.name AS subject_name, cs.score
           FROM confidence_scores cs
           JOIN topics t ON t.id = cs.topic_id
           JOIN subjects s ON s.id = t.subject_id
           WHERE cs.student_id = $1 AND cs.score < 60 AND s.id = $2
           ORDER BY cs.score ASC`;
    params = [studentId, subjectId];
  } else {
    sql = `SELECT cs.topic_id, t.title AS topic_title, s.id AS subject_id, s.name AS subject_name, cs.score
           FROM confidence_scores cs
           JOIN topics t ON t.id = cs.topic_id
           JOIN subjects s ON s.id = t.subject_id
           WHERE cs.student_id = $1 AND cs.score < 60
           ORDER BY cs.score ASC`;
    params = [studentId];
  }

  const rows = await query<{
    topic_id: string;
    topic_title: string;
    subject_id: string;
    subject_name: string;
    score: number;
  }>(sql, params);

  return {
    weakTopics: rows.map((r) => ({
      topicId: r.topic_id,
      topicTitle: r.topic_title,
      subjectId: r.subject_id,
      subjectName: r.subject_name,
      score: r.score,
    })),
  };
}

// ─────────────────────────────────────────────
// getDueReviews
// ─────────────────────────────────────────────

export interface DueTopic {
  topicId: string;
  topicTitle: string;
  subjectId: string;
  subjectName: string;
  nextReviewAt: string;
}

export async function getDueReviews(
  studentId: string,
): Promise<{ dueTopics: DueTopic[] }> {
  const rows = await query<{
    topic_id: string;
    topic_title: string;
    subject_id: string;
    subject_name: string;
    next_review_at: string;
  }>(
    `SELECT srs.topic_id, t.title AS topic_title, s.id AS subject_id, s.name AS subject_name, srs.next_review_at::text
     FROM spaced_repetition_schedule srs
     JOIN topics t ON t.id = srs.topic_id
     JOIN subjects s ON s.id = t.subject_id
     WHERE srs.student_id = $1 AND srs.next_review_at <= now()
     ORDER BY srs.next_review_at ASC`,
    [studentId],
  );

  return {
    dueTopics: rows.map((r) => ({
      topicId: r.topic_id,
      topicTitle: r.topic_title,
      subjectId: r.subject_id,
      subjectName: r.subject_name,
      nextReviewAt: r.next_review_at,
    })),
  };
}
