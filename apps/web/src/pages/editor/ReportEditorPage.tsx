/**
 * ReportEditorPage — LaTeX document editor with template picker, AI assist, and collaborators.
 * Route: /editor/:docId
 */

import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { colors } from "../../styles/tokens.js";

const API_BASE = "/api/v1";
function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem("accessToken");
  return token ? { Authorization: `Bearer ${token}` } : {};
}
async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: getAuthHeaders() });
  if (!res.ok) { const b = (await res.json().catch(() => ({}))) as { error?: { message?: string } }; throw new Error(b.error?.message ?? `Error ${res.status}`); }
  return res.json() as Promise<T>;
}
async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...getAuthHeaders() }, body: JSON.stringify(body) });
  if (!res.ok) { const b = (await res.json().catch(() => ({}))) as { error?: { message?: string } }; throw new Error(b.error?.message ?? `Error ${res.status}`); }
  return res.json() as Promise<T>;
}
async function putJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json", ...getAuthHeaders() }, body: JSON.stringify(body) });
  if (!res.ok) { const b = (await res.json().catch(() => ({}))) as { error?: { message?: string } }; throw new Error(b.error?.message ?? `Error ${res.status}`); }
  return res.json() as Promise<T>;
}

interface Template { id: string; title: string; type: string; source: "builtin" | "professor"; }
interface Document { id: string; title: string; content_latex: string; report_type: string; citation_style: string; collaborators: Array<{ student_id: string; role: string }>; }

export function ReportEditorPage() {
  const { docId } = useParams<{ docId: string }>();
  const navigate = useNavigate();
  const [doc, setDoc] = useState<Document | null>(null);
  const [content, setContent] = useState("");
  const [templates, setTemplates] = useState<Template[]>([]);
  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [citationStyle, setCitationStyle] = useState("apa");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const loadDoc = useCallback(async () => {
    if (!docId) return;
    setLoading(true);
    try {
      const data = await fetchJson<{ document: Document }>(`${API_BASE}/editor/documents/${docId}`);
      setDoc(data.document);
      setContent(data.document.content_latex);
      setCitationStyle(data.document.citation_style);
    } catch (err) { setError(err instanceof Error ? err.message : "Failed to load document"); }
    finally { setLoading(false); }
  }, [docId]);

  const loadTemplates = useCallback(async () => {
    try {
      const data = await fetchJson<{ templates: Template[] }>(`${API_BASE}/editor/templates`);
      setTemplates(data.templates);
    } catch { /* non-critical */ }
  }, []);

  useEffect(() => { void loadDoc(); void loadTemplates(); }, [loadDoc, loadTemplates]);

  const handleSave = async () => {
    if (!docId) return;
    setSaving(true);
    try { await putJson(`${API_BASE}/editor/documents/${docId}`, { contentLatex: content }); }
    catch (err) { setError(err instanceof Error ? err.message : "Save failed"); }
    finally { setSaving(false); }
  };

  const handleAiAssist = async () => {
    if (!docId || !doc) return;
    try {
      const data = await postJson<{ structureSuggestion: string; citationExample: string }>(
        `${API_BASE}/editor/documents/${docId}/ai-assist`,
        { reportType: doc.report_type, citationStyle },
      );
      setAiSuggestion(`Structure: ${data.structureSuggestion}\n\nCitation example: ${data.citationExample}`);
    } catch (err) { setError(err instanceof Error ? err.message : "AI assist failed"); }
  };

  const handleInvite = async () => {
    if (!docId || !inviteEmail) return;
    try {
      await postJson(`${API_BASE}/editor/documents/${docId}/collaborators`, { email: inviteEmail, role: "editor" });
      setInviteEmail("");
      void loadDoc();
    } catch (err) { setError(err instanceof Error ? err.message : "Invite failed"); }
  };

  const applyTemplate = (template: Template) => {
    const stub = `% Template: ${template.title}\n% Type: ${template.type}\n\n\\documentclass{article}\n\\begin{document}\n% Start writing here...\n\\end{document}`;
    setContent(stub);
  };

  if (loading) return <div style={{ padding: 32, color: colors.gray700 }}>Loading document…</div>;

  return (
    <div style={{ minHeight: "100vh", background: colors.white, fontFamily: "system-ui, sans-serif", display: "flex", flexDirection: "column" }}>
      {/* Header */}
      <div style={{ background: colors.green700, color: colors.white, padding: "12px 24px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <div style={{ fontSize: 11, opacity: 0.8 }}>Tensora by GreenTensor — Report Editor</div>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{doc?.title ?? "Document"}</div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <select value={citationStyle} onChange={(e) => setCitationStyle(e.target.value)} style={{ padding: "6px 10px", borderRadius: 6, border: "none", fontSize: 13 }}>
            {["apa", "mla", "ieee", "chicago"].map((s) => <option key={s} value={s}>{s.toUpperCase()}</option>)}
          </select>
          <button onClick={() => void handleSave()} disabled={saving} style={{ padding: "8px 18px", borderRadius: 6, border: "none", background: saving ? colors.green100 : colors.white, color: saving ? colors.gray700 : colors.green700, fontWeight: 700, cursor: saving ? "not-allowed" : "pointer" }}>
            {saving ? "Saving…" : "Save"}
          </button>
          <button onClick={() => setSidebarOpen((o) => !o)} style={{ padding: "8px 12px", borderRadius: 6, border: "none", background: "rgba(255,255,255,0.2)", color: colors.white, cursor: "pointer" }}>
            {sidebarOpen ? "Hide Sidebar" : "Show Sidebar"}
          </button>
        </div>
      </div>

      {error && <div role="alert" style={{ padding: "10px 24px", background: "#FFEBEE", color: "#C62828", fontSize: 13 }}>{error} <button onClick={() => setError(null)} style={{ marginLeft: 8, background: "none", border: "none", cursor: "pointer", color: "#C62828" }}>✕</button></div>}

      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
        {/* Sidebar */}
        {sidebarOpen && (
          <div style={{ width: 280, borderRight: `1px solid ${colors.green100}`, padding: 16, overflowY: "auto", background: colors.gray100 }}>
            <h3 style={{ fontSize: 13, fontWeight: 700, color: colors.green900, marginBottom: 12, textTransform: "uppercase", letterSpacing: "0.06em" }}>Templates</h3>
            {templates.map((t) => (
              <button key={t.id} onClick={() => applyTemplate(t)} style={{ display: "block", width: "100%", textAlign: "left", padding: "8px 12px", marginBottom: 6, borderRadius: 6, border: `1px solid ${colors.green100}`, background: colors.white, cursor: "pointer", fontSize: 13, color: colors.gray700 }}>
                <div style={{ fontWeight: 600, color: colors.green900 }}>{t.title}</div>
                <div style={{ fontSize: 11, color: colors.gray700 }}>{t.source === "professor" ? "👨‍🏫 Professor" : "📄 Built-in"}</div>
              </button>
            ))}

            <h3 style={{ fontSize: 13, fontWeight: 700, color: colors.green900, margin: "20px 0 12px", textTransform: "uppercase", letterSpacing: "0.06em" }}>AI Assist</h3>
            <button onClick={() => void handleAiAssist()} style={{ width: "100%", padding: "8px 12px", borderRadius: 6, border: "none", background: colors.green700, color: colors.white, fontWeight: 600, cursor: "pointer", fontSize: 13 }}>Get Structure Suggestions</button>
            {aiSuggestion && <div style={{ marginTop: 10, padding: 10, background: colors.white, borderRadius: 6, border: `1px solid ${colors.green100}`, fontSize: 12, color: colors.gray700, whiteSpace: "pre-wrap" }}>{aiSuggestion}</div>}

            <h3 style={{ fontSize: 13, fontWeight: 700, color: colors.green900, margin: "20px 0 12px", textTransform: "uppercase", letterSpacing: "0.06em" }}>Collaborators</h3>
            {doc?.collaborators.map((c) => (
              <div key={c.student_id} style={{ fontSize: 12, color: colors.gray700, padding: "4px 0" }}>👤 {c.role}</div>
            ))}
            <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
              <input value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="email@university.edu" style={{ flex: 1, padding: "6px 8px", borderRadius: 6, border: `1px solid ${colors.green100}`, fontSize: 12 }} />
              <button onClick={() => void handleInvite()} style={{ padding: "6px 10px", borderRadius: 6, border: "none", background: colors.green700, color: colors.white, cursor: "pointer", fontSize: 12 }}>Invite</button>
            </div>
          </div>
        )}

        {/* Editor pane */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: 16 }}>
          <div style={{ fontSize: 12, color: colors.gray700, marginBottom: 8 }}>LaTeX Source</div>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            style={{ flex: 1, fontFamily: "monospace", fontSize: 13, padding: 12, border: `1px solid ${colors.green100}`, borderRadius: 8, resize: "none", outline: "none", lineHeight: 1.6 }}
            placeholder="% Start writing LaTeX here..."
            aria-label="LaTeX source editor"
          />
        </div>

        {/* Preview pane */}
        <div style={{ flex: 1, borderLeft: `1px solid ${colors.green100}`, padding: 16, background: colors.gray100 }}>
          <div style={{ fontSize: 12, color: colors.gray700, marginBottom: 8 }}>Preview</div>
          <div style={{ background: colors.white, borderRadius: 8, padding: 24, minHeight: 400, border: `1px solid ${colors.green100}`, color: colors.gray700, fontSize: 13 }}>
            <div style={{ textAlign: "center", color: colors.green700, fontWeight: 600, marginBottom: 16 }}>📄 PDF Preview</div>
            <div style={{ fontSize: 12, color: colors.gray700, textAlign: "center" }}>
              Live PDF preview requires LaTeX compilation.<br />
              Click <strong>Save</strong> then use the <strong>Export PDF</strong> button.
            </div>
            <div style={{ marginTop: 24, textAlign: "center" }}>
              <button onClick={() => navigate(`/editor/${docId ?? ""}/export`)} style={{ padding: "8px 18px", borderRadius: 6, border: `1px solid ${colors.green700}`, background: "transparent", color: colors.green700, cursor: "pointer", fontWeight: 600, fontSize: 13 }}>
                Export PDF (stub)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ReportEditorPage;
