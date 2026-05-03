/**
 * ProfessorPortalPage — template management for professors.
 * Route: /professor
 */

import { useState, useEffect, useCallback } from "react";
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

interface Template {
  id: string;
  subject_name: string;
  assignment_type: string;
  academic_year: string;
  file_format: string;
  status: "active" | "retired";
  version: number;
  created_at: string;
}

interface TemplateStats { usageCount: number; avgPageCount: number | null; }

export function ProfessorPortalPage() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showUpload, setShowUpload] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadForm, setUploadForm] = useState({ subjectName: "", assignmentType: "lab_report", academicYear: "2025-2026" });
  const [uploading, setUploading] = useState(false);
  const [stats, setStats] = useState<Record<string, TemplateStats>>({});

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchJson<{ templates: Template[] }>(`${API_BASE}/professor/templates`);
      setTemplates(data.templates);
    } catch (err) { setError(err instanceof Error ? err.message : "Failed to load templates"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadTemplates(); }, [loadTemplates]);

  const loadStats = async (templateId: string) => {
    try {
      const data = await fetchJson<TemplateStats>(`${API_BASE}/professor/templates/${templateId}/stats`);
      setStats((prev) => ({ ...prev, [templateId]: data }));
    } catch { /* ignore */ }
  };

  const handleUpload = async () => {
    if (!selectedFile || !uploadForm.subjectName) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("subjectName", uploadForm.subjectName);
      formData.append("assignmentType", uploadForm.assignmentType);
      formData.append("academicYear", uploadForm.academicYear);
      const res = await fetch(`${API_BASE}/professor/templates`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: formData,
      });
      if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
      setShowUpload(false);
      setSelectedFile(null);
      setUploadForm({ subjectName: "", assignmentType: "lab_report", academicYear: "2025-2026" });
      void loadTemplates();
    } catch (err) { setError(err instanceof Error ? err.message : "Upload failed"); }
    finally { setUploading(false); }
  };

  const handleRetire = async (templateId: string) => {
    try {
      await fetch(`${API_BASE}/professor/templates/${templateId}`, { method: "DELETE", headers: getAuthHeaders() });
      void loadTemplates();
    } catch (err) { setError(err instanceof Error ? err.message : "Failed to retire template"); }
  };

  const inputStyle: React.CSSProperties = { width: "100%", padding: "8px 10px", borderRadius: 6, border: `1px solid ${colors.green100}`, fontSize: 13, boxSizing: "border-box", marginBottom: 10 };

  return (
    <div style={{ minHeight: "100vh", background: colors.white, fontFamily: "system-ui, sans-serif" }}>
      <div style={{ background: colors.green700, color: colors.white, padding: "20px 32px" }}>
        <div style={{ fontSize: 11, opacity: 0.8 }}>Tensora by GreenTensor</div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Professor Portal</h1>
        <p style={{ margin: "4px 0 0", fontSize: 13, opacity: 0.85 }}>Manage assignment templates for your department</p>
      </div>

      <div style={{ maxWidth: 900, margin: "0 auto", padding: "28px 24px" }}>
        {error && <div role="alert" style={{ padding: "12px 16px", borderRadius: 8, background: "#FFEBEE", border: "1px solid #EF9A9A", color: "#C62828", marginBottom: 20, fontSize: 13 }}>{error}</div>}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: colors.green900 }}>Template Library</h2>
          <button onClick={() => setShowUpload(true)} style={{ padding: "10px 20px", borderRadius: 8, border: "none", background: colors.green700, color: colors.white, fontWeight: 700, cursor: "pointer", fontSize: 14 }}>+ Upload Template</button>
        </div>

        {/* Upload modal */}
        {showUpload && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100 }}>
            <div style={{ background: colors.white, borderRadius: 12, padding: 28, width: 440, boxShadow: "0 8px 32px rgba(0,0,0,0.15)" }}>
              <h3 style={{ margin: "0 0 20px", color: colors.green900 }}>Upload Format Template</h3>
              <label style={{ display: "block", marginBottom: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: colors.gray700, marginBottom: 4 }}>File (PDF, DOCX, or .tex)</div>
                <div style={{ border: `2px dashed ${colors.green500}`, borderRadius: 8, padding: "20px", textAlign: "center", cursor: "pointer", background: selectedFile ? colors.green100 : colors.gray100 }}
                  onClick={() => document.getElementById("template-file-input")?.click()}>
                  {selectedFile ? `📄 ${selectedFile.name}` : "Click to browse or drag & drop"}
                </div>
                <input id="template-file-input" type="file" accept=".pdf,.docx,.tex" style={{ display: "none" }} onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)} />
              </label>
              <input value={uploadForm.subjectName} onChange={(e) => setUploadForm((f) => ({ ...f, subjectName: e.target.value }))} placeholder="Subject name (e.g. Thermodynamics)" style={inputStyle} />
              <select value={uploadForm.assignmentType} onChange={(e) => setUploadForm((f) => ({ ...f, assignmentType: e.target.value }))} style={inputStyle}>
                {["lab_report", "essay", "project_report", "assignment", "thesis_chapter"].map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}
              </select>
              <input value={uploadForm.academicYear} onChange={(e) => setUploadForm((f) => ({ ...f, academicYear: e.target.value }))} placeholder="Academic year (e.g. 2025-2026)" style={inputStyle} />
              <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
                <button onClick={() => void handleUpload()} disabled={uploading || !selectedFile} style={{ flex: 1, padding: "10px", borderRadius: 6, border: "none", background: uploading ? colors.green100 : colors.green700, color: colors.white, fontWeight: 700, cursor: uploading ? "not-allowed" : "pointer" }}>
                  {uploading ? "Uploading…" : "Upload"}
                </button>
                <button onClick={() => setShowUpload(false)} style={{ flex: 1, padding: "10px", borderRadius: 6, border: `1px solid ${colors.green700}`, background: "transparent", color: colors.green700, fontWeight: 600, cursor: "pointer" }}>Cancel</button>
              </div>
            </div>
          </div>
        )}

        {/* Template cards */}
        {loading ? (
          <div style={{ color: colors.gray700 }}>Loading templates…</div>
        ) : templates.length === 0 ? (
          <div style={{ textAlign: "center", padding: "48px 24px", color: colors.gray700 }}>No templates yet. Upload your first template above.</div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 16 }}>
            {templates.map((t) => (
              <div key={t.id} style={{ border: `1px solid ${colors.green100}`, borderRadius: 10, padding: 16, background: t.status === "retired" ? colors.gray100 : colors.white, opacity: t.status === "retired" ? 0.6 : 1 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                  <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 10, background: colors.green100, color: colors.green700, fontWeight: 600, textTransform: "uppercase" }}>{t.assignment_type.replace(/_/g, " ")}</span>
                  <span style={{ fontSize: 11, color: colors.gray700 }}>v{t.version}</span>
                </div>
                <div style={{ fontWeight: 700, color: colors.green900, marginBottom: 4 }}>{t.subject_name}</div>
                <div style={{ fontSize: 12, color: colors.gray700, marginBottom: 8 }}>{t.academic_year} · {t.file_format.toUpperCase()}</div>
                {stats[t.id] && (
                  <div style={{ fontSize: 12, color: colors.gray700, marginBottom: 8 }}>
                    📊 {stats[t.id]!.usageCount} uses · avg {stats[t.id]!.avgPageCount ?? "—"} pages
                  </div>
                )}
                <div style={{ display: "flex", gap: 6 }}>
                  <button onClick={() => void loadStats(t.id)} style={{ flex: 1, padding: "5px", borderRadius: 5, border: `1px solid ${colors.green100}`, background: "transparent", color: colors.green700, cursor: "pointer", fontSize: 11 }}>Stats</button>
                  {t.status === "active" && (
                    <button onClick={() => void handleRetire(t.id)} style={{ flex: 1, padding: "5px", borderRadius: 5, border: "1px solid #EF9A9A", background: "transparent", color: "#C62828", cursor: "pointer", fontSize: 11 }}>Retire</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Department cohort overview */}
        <div style={{ marginTop: 36, padding: 20, borderRadius: 10, background: colors.gray100, border: `1px solid ${colors.green100}` }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 700, color: colors.green900 }}>Department Cohort</h3>
          <p style={{ margin: 0, fontSize: 13, color: colors.gray700 }}>
            Student count and usage statistics are shown anonymously above. Individual student data is never exposed.
          </p>
        </div>
      </div>
    </div>
  );
}

export default ProfessorPortalPage;
