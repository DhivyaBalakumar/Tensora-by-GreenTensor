-- Migration 010: Collaborative Jam Board tables

CREATE TABLE jam_boards (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id       UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  creator_id       UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  title            TEXT NOT NULL,
  join_link_token  TEXT UNIQUE,
  link_active      BOOLEAN NOT NULL DEFAULT TRUE,
  canvas_state     JSONB NOT NULL DEFAULT '{}',            -- whiteboard strokes, sticky notes, mind map
  notes_content    TEXT NOT NULL DEFAULT '',
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
  started_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at         TIMESTAMPTZ
);

CREATE INDEX idx_jam_boards_subject_id ON jam_boards (subject_id);
CREATE INDEX idx_jam_boards_creator_id ON jam_boards (creator_id);
CREATE INDEX idx_jam_boards_join_link_token ON jam_boards (join_link_token) WHERE join_link_token IS NOT NULL;
CREATE INDEX idx_jam_boards_status ON jam_boards (status);

CREATE TABLE jam_board_participants (
  board_id        UUID NOT NULL REFERENCES jam_boards(id) ON DELETE CASCADE,
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  joined_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  left_at         TIMESTAMPTZ,
  topics_covered  TEXT[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (board_id, student_id)
);

CREATE INDEX idx_jam_board_participants_student_id ON jam_board_participants (student_id);

CREATE TABLE jam_board_flashcard_decks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id    UUID NOT NULL REFERENCES jam_boards(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  cards       JSONB NOT NULL DEFAULT '[]',                 -- [{front: string, back: string}]
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_jam_board_flashcard_decks_board_id ON jam_board_flashcard_decks (board_id);
