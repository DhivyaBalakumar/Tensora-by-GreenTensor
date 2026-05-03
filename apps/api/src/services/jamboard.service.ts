/**
 * Jam Board Service — collaborative study sessions.
 * WebSocket real-time sync requires a Socket.io/ws server setup (stub here).
 * REST endpoints handle state persistence.
 */

import { randomUUID } from "crypto";

import { query, withTransaction } from "../lib/database.js";
import { getRedisClient } from "../lib/redis.js";
import { logger } from "../lib/logger.js";
import { AppError } from "../middleware/errorHandler.js";

// ─────────────────────────────────────────────
// DB row types
// ─────────────────────────────────────────────

interface BoardRow {
  id: string;
  subject_id: string;
  creator_id: string;
  title: string;
  join_link_token: string | null;
  link_active: boolean;
  canvas_state: Record<string, unknown>;
  notes_content: string;
  status: "active" | "ended";
  started_at: string;
  ended_at: string | null;
}

interface ParticipantRow {
  board_id: string;
  student_id: string;
  joined_at: string;
  left_at: string | null;
  topics_covered: string[];
}

interface FlashcardDeckRow {
  id: string;
  board_id: string;
  title: string;
  cards: Array<{ front: string; back: string }>;
  created_at: string;
}

// ─────────────────────────────────────────────
// createBoard
// ─────────────────────────────────────────────

export async function createBoard(
  creatorId: string,
  subjectId: string,
  title: string,
): Promise<{ boardId: string; joinLinkToken: string; title: string }> {
  const joinLinkToken = randomUUID();

  const rows = await query<BoardRow>(
    `INSERT INTO jam_boards (subject_id, creator_id, title, join_link_token)
     VALUES ($1, $2, $3, $4)
     RETURNING id, title, join_link_token`,
    [subjectId, creatorId, title, joinLinkToken],
  );
  const board = rows[0];
  if (!board) throw new AppError(500, "CREATE_FAILED", "Failed to create Jam Board");

  // Add creator as participant
  await query(
    `INSERT INTO jam_board_participants (board_id, student_id)
     VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [board.id, creatorId],
  );

  logger.info({ boardId: board.id, creatorId, subjectId }, "Jam Board created");
  return { boardId: board.id, joinLinkToken, title: board.title };
}

// ─────────────────────────────────────────────
// getBoardState
// ─────────────────────────────────────────────

export async function getBoardState(boardId: string, studentId: string) {
  const rows = await query<BoardRow>(
    "SELECT * FROM jam_boards WHERE id = $1",
    [boardId],
  );
  const board = rows[0];
  if (!board) throw new AppError(404, "BOARD_NOT_FOUND", "Jam Board not found");

  // Verify access
  if (board.creator_id !== studentId) {
    const partRows = await query<{ student_id: string }>(
      "SELECT student_id FROM jam_board_participants WHERE board_id = $1 AND student_id = $2",
      [boardId, studentId],
    );
    if (partRows.length === 0) {
      throw new AppError(403, "FORBIDDEN", "You are not a participant of this board");
    }
  }

  const participants = await query<ParticipantRow>(
    "SELECT * FROM jam_board_participants WHERE board_id = $1",
    [boardId],
  );

  const flashcardDecks = await query<FlashcardDeckRow>(
    "SELECT * FROM jam_board_flashcard_decks WHERE board_id = $1",
    [boardId],
  );

  return { board, participants, flashcardDecks };
}

// ─────────────────────────────────────────────
// toggleJoinLink
// ─────────────────────────────────────────────

export async function toggleJoinLink(
  boardId: string,
  creatorId: string,
  active: boolean,
): Promise<{ linkActive: boolean }> {
  const rows = await query<{ link_active: boolean }>(
    `UPDATE jam_boards SET link_active = $1
     WHERE id = $2 AND creator_id = $3
     RETURNING link_active`,
    [active, boardId, creatorId],
  );
  if (rows.length === 0) throw new AppError(404, "BOARD_NOT_FOUND", "Board not found or not authorized");
  return { linkActive: rows[0]!.link_active };
}

// ─────────────────────────────────────────────
// joinBoard
// ─────────────────────────────────────────────

export async function joinBoard(
  boardId: string,
  studentId: string,
  joinLinkToken?: string,
): Promise<{ joined: boolean }> {
  const rows = await query<BoardRow>(
    "SELECT id, link_active, join_link_token, status FROM jam_boards WHERE id = $1",
    [boardId],
  );
  const board = rows[0];
  if (!board) throw new AppError(404, "BOARD_NOT_FOUND", "Jam Board not found");
  if (board.status === "ended") throw new AppError(422, "BOARD_ENDED", "This Jam Board session has ended");

  if (joinLinkToken) {
    if (!board.link_active) {
      throw new AppError(403, "LINK_INACTIVE", "This join link is no longer active");
    }
    if (board.join_link_token !== joinLinkToken) {
      throw new AppError(403, "INVALID_TOKEN", "Invalid join link token");
    }
  }

  await query(
    `INSERT INTO jam_board_participants (board_id, student_id)
     VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [boardId, studentId],
  );

  return { joined: true };
}

// ─────────────────────────────────────────────
// endSession
// ─────────────────────────────────────────────

export async function endSession(
  boardId: string,
  creatorId: string,
): Promise<{ ended: boolean; carbonPerParticipant: number }> {
  const rows = await query<BoardRow>(
    "SELECT * FROM jam_boards WHERE id = $1 AND creator_id = $2",
    [boardId, creatorId],
  );
  const board = rows[0];
  if (!board) throw new AppError(404, "BOARD_NOT_FOUND", "Board not found or not authorized");

  await query(
    "UPDATE jam_boards SET status = 'ended', ended_at = now() WHERE id = $1",
    [boardId],
  );

  // Get active participants
  const participants = await query<{ student_id: string }>(
    "SELECT student_id FROM jam_board_participants WHERE board_id = $1",
    [boardId],
  );

  const participantCount = participants.length || 1;

  // Stub carbon split: 0.01 gCO2e total for the session, split equally
  const totalCarbon = 0.01;
  const carbonPerParticipant = totalCarbon / participantCount;

  logger.info({ boardId, participantCount, carbonPerParticipant }, "Jam Board session ended");
  return { ended: true, carbonPerParticipant };
}

// ─────────────────────────────────────────────
// sendInvitation
// ─────────────────────────────────────────────

export async function sendInvitation(
  boardId: string,
  _creatorId: string,
  email: string,
): Promise<{ sent: boolean }> {
  const redis = getRedisClient();
  const key = `jamboard:invite:${boardId}:${email.toLowerCase()}`;
  await redis.setex(key, 24 * 60 * 60, JSON.stringify({ boardId, email, sentAt: new Date().toISOString() }));
  logger.info({ boardId, email }, "Jam Board invitation stored");
  return { sent: true };
}

// ─────────────────────────────────────────────
// updateCanvasState
// ─────────────────────────────────────────────

export async function updateCanvasState(
  boardId: string,
  studentId: string,
  canvasState: Record<string, unknown>,
): Promise<void> {
  // Verify participant
  await getBoardState(boardId, studentId);
  await query(
    "UPDATE jam_boards SET canvas_state = $1 WHERE id = $2",
    [JSON.stringify(canvasState), boardId],
  );
}

// ─────────────────────────────────────────────
// updateNotes
// ─────────────────────────────────────────────

export async function updateNotes(
  boardId: string,
  studentId: string,
  notesContent: string,
): Promise<void> {
  await getBoardState(boardId, studentId);
  await query(
    "UPDATE jam_boards SET notes_content = $1 WHERE id = $2",
    [notesContent, boardId],
  );
}

// ─────────────────────────────────────────────
// Flashcard decks
// ─────────────────────────────────────────────

export async function getFlashcardDecks(boardId: string): Promise<FlashcardDeckRow[]> {
  return query<FlashcardDeckRow>(
    "SELECT * FROM jam_board_flashcard_decks WHERE board_id = $1 ORDER BY created_at ASC",
    [boardId],
  );
}

export async function upsertFlashcardDeck(
  boardId: string,
  _studentId: string,
  title: string,
  cards: Array<{ front: string; back: string }>,
): Promise<FlashcardDeckRow> {
  const rows = await query<FlashcardDeckRow>(
    `INSERT INTO jam_board_flashcard_decks (board_id, title, cards)
     VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING
     RETURNING *`,
    [boardId, title, JSON.stringify(cards)],
  );
  if (rows.length === 0) {
    // Update existing
    const updated = await query<FlashcardDeckRow>(
      `UPDATE jam_board_flashcard_decks SET cards = $1
       WHERE board_id = $2 AND title = $3
       RETURNING *`,
      [JSON.stringify(cards), boardId, title],
    );
    return updated[0]!;
  }
  return rows[0]!;
}
