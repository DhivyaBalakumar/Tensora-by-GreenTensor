import { Route, Routes } from "react-router-dom";

import { CalendarReviewPage } from "./pages/ingestion/CalendarReviewPage.js";
import { MaterialOutlinePage } from "./pages/ingestion/MaterialOutlinePage.js";
import { OnboardingPage } from "./pages/onboarding/OnboardingPage.js";
import { StudyAidsPage } from "./pages/subject/StudyAidsPage.js";
import { TestPage } from "./pages/subject/TestPage.js";
import { ProgressDashboardPage } from "./pages/dashboard/ProgressDashboardPage.js";
import { SustainabilityPage } from "./pages/sustainability/SustainabilityPage.js";
import { ReportEditorPage } from "./pages/editor/ReportEditorPage.js";
import { JamBoardPage } from "./pages/jamboard/JamBoardPage.js";
import { ProfessorPortalPage } from "./pages/professor/ProfessorPortalPage.js";
import { colors } from "./styles/tokens.js";

export default function App() {
  return (
    <Routes>
      <Route path="/onboarding" element={<OnboardingPage />} />
      <Route path="/ingestion/calendar" element={<CalendarReviewPage />} />
      <Route path="/ingestion/materials/:subjectId" element={<MaterialOutlinePage />} />
      <Route path="/subjects/:subjectId/aids" element={<StudyAidsPage />} />
      <Route path="/subjects/:subjectId/test" element={<TestPage />} />
      <Route path="/progress" element={<ProgressDashboardPage />} />
      <Route path="/sustainability" element={<SustainabilityPage />} />
      <Route path="/editor/:docId" element={<ReportEditorPage />} />
      <Route path="/jamboard/:boardId" element={<JamBoardPage />} />
      <Route path="/professor" element={<ProfessorPortalPage />} />
      <Route
        path="/"
        element={
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              minHeight: "100vh",
              fontFamily: "system-ui, sans-serif",
              background: colors.white,
              color: colors.green700,
            }}
          >
            <div style={{ fontSize: "0.875rem", color: colors.green500, marginBottom: "0.5rem", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase" }}>
              🌿 Powered by Carbon-Efficient AI
            </div>
            <h1 style={{ fontSize: "2.25rem", marginBottom: "0.5rem", fontWeight: 800, color: colors.green900 }}>
              Tensora by GreenTensor
            </h1>
            <p style={{ color: colors.gray700, marginBottom: "2rem", fontSize: "1.125rem" }}>
              AI-powered semester study planner
            </p>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", justifyContent: "center" }}>
              {[
                { label: "Get Started", href: "/onboarding", primary: true },
                { label: "Progress", href: "/progress", primary: false },
                { label: "Sustainability", href: "/sustainability", primary: false },
                { label: "Professor Portal", href: "/professor", primary: false },
              ].map((link) => (
                <a key={link.href} href={link.href} style={{
                  padding: "0.75rem 1.5rem",
                  borderRadius: "0.5rem",
                  border: link.primary ? "none" : `1.5px solid ${colors.green700}`,
                  background: link.primary ? colors.green700 : "transparent",
                  color: link.primary ? colors.white : colors.green700,
                  fontWeight: 600,
                  textDecoration: "none",
                  fontSize: "0.9375rem",
                }}>
                  {link.label}
                </a>
              ))}
            </div>
          </div>
        }
      />
    </Routes>
  );
}
