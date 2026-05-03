/**
 * JamBoardPage — collaborative study session.
 * Route: /jamboard/:boardId
 * Note: Real-time sync requires WebSocket server (stub here — REST polling).
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { useParams } from "react-router-dom";
import { colors } from "../../styles/tokens.js";

const API_BASE = "/api/v1";
function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem("accessToken");
  return token ? { Authorization: `Bearer ${token}` } : {};
}
async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: getAuthHeaders() });
  if (!res.ok) throw new Error(`Error ${res.status}`);
  return res.json() as Promise<T>;
}
async function putJson(url: string, body: unknown): Promise<void> {
  await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json", ...getAuthHeaders() }, body: JSON.stringify(body) });
}

interface StickyNote { id: string; text: string; x: number; y: number; color: string; }
interface Participant { student_id: string; joined_at: string; }
interface FlashcardDeck { id: string; title: string; cards: Array<{ front: string; back: string }>; }

const STICKY_COLORS = ["#FFF9C4", "#C8E6C9", "#BBDEFB", "#F8BBD0", "#E1BEE7"];

export function JamBoardPage() {
  const { boardId } = useParams<{ boardId: string }>();
  const [notes, setNotes] = useState<StickyNote[]>([]);
  const [notesContent, setNotesContent] = useState("");
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [flashcardDecks, setFlashcardDecks] = useState<FlashcardDeck[]>([]);
  const [activeFlashcard, setActiveFlashcard] = useState<{ deckIdx: number; cardIdx: number; flipped: boolean } | null>(null);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(false);
  const [bottomOpen, setBottomOpen] = useState(false);
  const [carbonSplit] = useState(0.01);
  const [reconnecting] = useState(false); // WebSocket stub
  const [loading, setLoading] = useState(true);
  const notesTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadBoard = useCallback(async () => {
    if (!boardId) return;
    try {
      const data = await fetchJson<{ board: { canvas_state: { notes?: StickyNote[] }; notes_content: string }; participants: Participant[]; flashcardDecks: FlashcardDeck[] }>(`${API_BASE}/jamboard/${boardId}`);
      setNotes(data.board.canvas_state.notes ?? []);
      setNotesContent(data.board.notes_content);
      setParticipants(data.participants);
      setFlashcardDecks(data.flashcardDecks);
    } catch { /* ignore */ }
    finally { setLoading(false); }
  }, [boardId]);

  useEffect(() => { void loadBoard(); }, [loadBoard]);

  const addStickyNote = () => {
    const newNote: StickyNote = {
      id: `note-${Date.now()}`,
      text: "New note",
      x: 50 + Math.random() * 300,
      y: 50 + Math.random() * 200,
      color: STICKY_COLORS[Math.floor(Math.random() * STICKY_COLORS.length)]!,
    };
    const updated = [...notes, newNote];
    setNotes(updated);
    void putJson(`${API_BASE}/jamboard/${boardId}/canvas`, { notes: updated });
  };

  const updateNote = (id: string, text: string) => {
    const updated = notes.map((n) => n.id === id ? { ...n, text } : n);
    setNotes(updated);
    void putJson(`${API_BASE}/jamboard/${boardId}/canvas`, { notes: updated });
  };

  const handleNotesChange = (value: string) => {
    setNotesContent(value);
    if (notesTimer.current) clearTimeout(notesTimer.current);
    notesTimer.current = setTimeout(() => {
      void putJson(`${API_BASE}/jamboard/${boardId}/notes`, { content: value });
    }, 1000);
  };

  if (loading) return <div style={{ padding: 32, color: colors.gray700 }}>Loading Jam Board…</div>;

  return (
    <div style={{ minHeight: "100vh", background: colors.white, fontFamily: "system-ui, sans-serif", display: "flex", flexDirection: "column" }}>
      {/* Header */}
      <div style={{ background: colors.green700, color: colors.white, padding: "10px 20px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <div style={{ fontSize: 11, opacity: 0.8 }}>Tensora by GreenTensor — Jam Board</div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>Collaborative Study Session</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 12, opacity: 0.9 }}>👥 {participants.length} participant{participants.length !== 1 ? "s" : ""}</span>
          <button onClick={() => setLeftOpen((o) => !o)} style={{ padding: "5px 10px", borderRadius: 5, border: "none", background: "rgba(255,255,255,0.2)", color: colors.white, cursor: "pointer", fontSize: 12 }}>Notes</button>
          <button onClick={() => setRightOpen((o) => !o)} style={{ padding: "5px 10px", borderRadius: 5, border: "none", background: "rgba(255,255,255,0.2)", color: colors.white, cursor: "pointer", fontSize: 12 }}>Mind Map</button>
          <button onClick={() => setBottomOpen((o) => !o)} style={{ padding: "5px 10px", borderRadius: 5, border: "none", background: "rgba(255,255,255,0.2)", color: colors.white, cursor: "pointer", fontSize: 12 }}>Flashcards</button>
        </div>
      </div>

      {reconnecting && (
        <div style={{ background: "#FFF3E0", padding: "8px 20px", fontSize: 13, color: "#E65100", textAlign: "center" }}>
          🔄 Reconnecting to real-time sync…
        </div>
      )}

      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
        {/* Left: Notes */}
        {leftOpen && (
          <div style={{ width: 240, borderRight: `1px solid ${colors.green100}`, padding: 12, background: colors.gray100, display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: colors.green900, marginBottom: 8, textTransform: "uppercase" }}>Shared Notes</div>
            <textarea
              value={notesContent}
              onChange={(e) => handleNotesChange(e.target.value)}
              style={{ flex: 1, fontFamily: "inherit", fontSize: 13, padding: 8, border: `1px solid ${colors.green100}`, borderRadius: 6, resize: "none", outline: "none" }}
              placeholder="Type shared notes here…"
            />
          </div>
        )}

        {/* Canvas */}
        <div style={{ flex: 1, position: "relative", overflow: "hidden", background: "#FAFAFA" }}>
          {/* Toolbar */}
          <div style={{ position: "absolute", top: 12, left: 12, display: "flex", gap: 8, zIndex: 10 }}>
            <button onClick={addStickyNote} style={{ padding: "6px 12px", borderRadius: 6, border: `1px solid ${colors.green500}`, background: colors.white, cursor: "pointer", fontSize: 12, color: colors.green700, fontWeight: 600 }}>
              + Sticky Note
            </button>
            <button style={{ padding: "6px 12px", borderRadius: 6, border: `1px solid ${colors.gray100}`, background: colors.white, cursor: "not-allowed", fontSize: 12, color: colors.gray700, opacity: 0.6 }} disabled title="Pen tool — requires canvas library">
              ✏️ Pen
            </button>
          </div>

          {/* Sticky notes */}
          {notes.map((note) => (
            <div key={note.id} style={{ position: "absolute", left: note.x, top: note.y, width: 160, minHeight: 80, background: note.color, borderRadius: 6, padding: 8, boxShadow: "0 2px 8px rgba(0,0,0,0.12)", cursor: "move" }}>
              <textarea
                value={note.text}
                onChange={(e) => updateNote(note.id, e.target.value)}
                style={{ width: "100%", minHeight: 60, background: "transparent", border: "none", outline: "none", fontFamily: "inherit", fontSize: 13, resize: "none" }}
              />
            </div>
          ))}

          {notes.length === 0 && (
            <div style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)", textAlign: "center", color: colors.gray700, fontSize: 14 }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>🗒️</div>
              Click "+ Sticky Note" to start collaborating
            </div>
          )}
        </div>

        {/* Right: Mind Map */}
        {rightOpen && (
          <div style={{ width: 220, borderLeft: `1px solid ${colors.green100}`, padding: 12, background: colors.gray100 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: colors.green900, marginBottom: 8, textTransform: "uppercase" }}>Mind Map</div>
            <div style={{ fontSize: 12, color: colors.gray700 }}>
              Mind map nodes from your study materials will appear here.<br /><br />
              <em>Full mind map rendering coming in Phase 15 polish.</em>
            </div>
          </div>
        )}
      </div>

      {/* Bottom: Flashcards */}
      {bottomOpen && (
        <div style={{ height: 200, borderTop: `1px solid ${colors.green100}`, padding: 12, background: colors.gray100, overflowX: "auto" }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: colors.green900, marginBottom: 8, textTransform: "uppercase" }}>Shared Flashcard Decks</div>
          {flashcardDecks.length === 0 ? (
            <div style={{ fontSize: 12, color: colors.gray700 }}>No flashcard decks yet. Add one from the study aids page.</div>
          ) : (
            <div style={{ display: "flex", gap: 12 }}>
              {flashcardDecks.map((deck, di) => (
                <div key={deck.id} style={{ minWidth: 160 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: colors.green900, marginBottom: 6 }}>{deck.title}</div>
                  {deck.cards.slice(0, 3).map((card, ci) => (
                    <div key={ci} onClick={() => setActiveFlashcard(activeFlashcard?.deckIdx === di && activeFlashcard.cardIdx === ci ? null : { deckIdx: di, cardIdx: ci, flipped: false })}
                      style={{ padding: "6px 10px", borderRadius: 6, background: activeFlashcard?.deckIdx === di && activeFlashcard.cardIdx === ci ? colors.green500 : colors.white, color: activeFlashcard?.deckIdx === di && activeFlashcard.cardIdx === ci ? colors.white : colors.gray700, border: `1px solid ${colors.green100}`, cursor: "pointer", fontSize: 12, marginBottom: 4 }}>
                      {activeFlashcard?.deckIdx === di && activeFlashcard.cardIdx === ci ? card.back : card.front}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Carbon split indicator */}
      <div style={{ background: colors.green100, padding: "6px 20px", fontSize: 12, color: colors.green900, display: "flex", justifyContent: "space-between" }}>
        <span>🌿 This session: ~{(carbonSplit * participants.length).toFixed(4)} gCO₂e shared among {participants.length} participant{participants.length !== 1 ? "s" : ""} ({carbonSplit.toFixed(4)} gCO₂e each)</span>
        <span style={{ opacity: 0.7 }}>Powered by Carbon-Efficient AI</span>
      </div>
    </div>
  );
}

export default JamBoardPage;
