/**
 * ESG Aggregation Service — institutional carbon/water reporting.
 * All student data is anonymized before exposure to institution admins.
 */

import { query } from "../lib/database.js";
import { getCurrentSemester } from "../lib/sustainabilityFormulas.js";
import { logger } from "../lib/logger.js";

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function semesterStartDate(semester: string): string {
  const [yearStr, term] = semester.split("-");
  const year = parseInt(yearStr ?? "2025", 10);
  switch (term) {
    case "Spring": return `${year}-01-01`;
    case "Summer": return `${year}-06-01`;
    default: return `${year}-08-01`;
  }
}

// ─────────────────────────────────────────────
// getEsgDashboard
// ─────────────────────────────────────────────

export interface EsgDashboard {
  semester: string;
  activeStudents: number;
  totalSessions: number;
  totalCarbonGco2e: number;
  totalWaterLiters: number;
  weeklyBreakdown: Array<{ week: string; carbonScore: number; waterScore: number; sessions: number }>;
  subjectBreakdown: Array<{ subjectName: string; carbonScore: number; sessions: number }>;
  featureBreakdown: Array<{ feature: string; carbonScore: number; sessions: number }>;
  certificationProgress: { currentScore: number; threshold: number; certified: boolean };
}

export async function getEsgDashboard(institutionId: string): Promise<EsgDashboard> {
  const semester = getCurrentSemester();
  const semStart = semesterStartDate(semester);

  // Totals — anonymized (no student identifiers)
  const totalsRows = await query<{
    active_students: string;
    total_sessions: string;
    total_carbon: string;
    total_water: string;
  }>(
    `SELECT
       COUNT(DISTINCT ss.student_id) AS active_students,
       COUNT(ss.id)                  AS total_sessions,
       COALESCE(SUM(ss.carbon_score), 0) AS total_carbon,
       COALESCE(SUM(ss.water_score), 0)  AS total_water
     FROM sustainability_sessions ss
     JOIN students s ON s.id = ss.student_id
     WHERE s.institution_id = $1
       AND ss.recorded_at >= $2
       AND s.deleted_at IS NULL`,
    [institutionId, semStart],
  );

  const totals = totalsRows[0]!;

  // Weekly breakdown
  const weeklyRows = await query<{
    week: string;
    carbon_score: string;
    water_score: string;
    sessions: string;
  }>(
    `SELECT
       to_char(date_trunc('week', ss.recorded_at), 'YYYY-MM-DD') AS week,
       COALESCE(SUM(ss.carbon_score), 0) AS carbon_score,
       COALESCE(SUM(ss.water_score), 0)  AS water_score,
       COUNT(ss.id)                       AS sessions
     FROM sustainability_sessions ss
     JOIN students s ON s.id = ss.student_id
     WHERE s.institution_id = $1
       AND ss.recorded_at >= $2
       AND s.deleted_at IS NULL
     GROUP BY date_trunc('week', ss.recorded_at)
     ORDER BY week ASC`,
    [institutionId, semStart],
  );

  // Feature breakdown
  const featureRows = await query<{
    feature: string;
    carbon_score: string;
    sessions: string;
  }>(
    `SELECT
       feature,
       COALESCE(SUM(ss.carbon_score), 0) AS carbon_score,
       COUNT(ss.id)                       AS sessions
     FROM sustainability_sessions ss,
          LATERAL unnest(ss.features_used) AS feature
     JOIN students s ON s.id = ss.student_id
     WHERE s.institution_id = $1
       AND ss.recorded_at >= $2
       AND s.deleted_at IS NULL
     GROUP BY feature
     ORDER BY carbon_score DESC`,
    [institutionId, semStart],
  );

  // Certification: avg carbon per student per session
  const certRows = await query<{ avg_carbon: string; student_count: string }>(
    `SELECT
       COALESCE(AVG(per_student.total_carbon / NULLIF(per_student.session_count, 0)), 0) AS avg_carbon,
       COUNT(*) AS student_count
     FROM (
       SELECT ss.student_id,
              SUM(ss.carbon_score) AS total_carbon,
              COUNT(ss.id)         AS session_count
       FROM sustainability_sessions ss
       JOIN students s ON s.id = ss.student_id
       WHERE s.institution_id = $1
         AND ss.recorded_at >= $2
         AND s.deleted_at IS NULL
       GROUP BY ss.student_id
     ) per_student`,
    [institutionId, semStart],
  );

  const avgCarbonPerSession = parseFloat(certRows[0]?.avg_carbon ?? "999");
  const CERT_THRESHOLD = 0.05;
  const certified = avgCarbonPerSession <= CERT_THRESHOLD;

  logger.info({ institutionId, semester, certified }, "ESG dashboard generated");

  return {
    semester,
    activeStudents: parseInt(totals.active_students, 10),
    totalSessions: parseInt(totals.total_sessions, 10),
    totalCarbonGco2e: parseFloat(totals.total_carbon),
    totalWaterLiters: parseFloat(totals.total_water),
    weeklyBreakdown: weeklyRows.map((r) => ({
      week: r.week,
      carbonScore: parseFloat(r.carbon_score),
      waterScore: parseFloat(r.water_score),
      sessions: parseInt(r.sessions, 10),
    })),
    subjectBreakdown: [], // subject-level breakdown requires joining through study sessions
    featureBreakdown: featureRows.map((r) => ({
      feature: r.feature,
      carbonScore: parseFloat(r.carbon_score),
      sessions: parseInt(r.sessions, 10),
    })),
    certificationProgress: {
      currentScore: avgCarbonPerSession,
      threshold: CERT_THRESHOLD,
      certified,
    },
  };
}

// ─────────────────────────────────────────────
// getCertificationStatus
// ─────────────────────────────────────────────

export interface CertificationStatus {
  certified: boolean;
  currentScore: number;
  threshold: number;
  semester: string;
}

export async function getCertificationStatus(institutionId: string): Promise<CertificationStatus> {
  const semester = getCurrentSemester();
  const semStart = semesterStartDate(semester);
  const CERT_THRESHOLD = 0.05;

  const rows = await query<{ avg_carbon: string }>(
    `SELECT COALESCE(AVG(per_student.avg_carbon), 999) AS avg_carbon
     FROM (
       SELECT ss.student_id,
              AVG(ss.carbon_score) AS avg_carbon
       FROM sustainability_sessions ss
       JOIN students s ON s.id = ss.student_id
       WHERE s.institution_id = $1
         AND ss.recorded_at >= $2
         AND s.deleted_at IS NULL
       GROUP BY ss.student_id
     ) per_student`,
    [institutionId, semStart],
  );

  const currentScore = parseFloat(rows[0]?.avg_carbon ?? "999");
  const certified = currentScore <= CERT_THRESHOLD;

  return { certified, currentScore, threshold: CERT_THRESHOLD, semester };
}

// ─────────────────────────────────────────────
// exportEsgReport
// ─────────────────────────────────────────────

export async function exportEsgReport(
  institutionId: string,
  format: "pdf" | "csv",
): Promise<{ content: string; contentType: string; filename: string }> {
  const dashboard = await getEsgDashboard(institutionId);

  if (format === "csv") {
    const lines = [
      "Tensora by GreenTensor — ESG Report",
      `Semester,${dashboard.semester}`,
      `Active Students,${dashboard.activeStudents}`,
      `Total Sessions,${dashboard.totalSessions}`,
      `Total Carbon (gCO2e),${dashboard.totalCarbonGco2e.toFixed(4)}`,
      `Total Water (liters),${dashboard.totalWaterLiters.toFixed(4)}`,
      `Certified,${dashboard.certificationProgress.certified}`,
      "",
      "Week,Carbon (gCO2e),Water (liters),Sessions",
      ...dashboard.weeklyBreakdown.map(
        (w) => `${w.week},${w.carbonScore.toFixed(4)},${w.waterScore.toFixed(4)},${w.sessions}`,
      ),
      "",
      "Feature,Carbon (gCO2e),Sessions",
      ...dashboard.featureBreakdown.map(
        (f) => `${f.feature},${f.carbonScore.toFixed(4)},${f.sessions}`,
      ),
    ];
    return {
      content: lines.join("\n"),
      contentType: "text/csv",
      filename: `esg-report-${dashboard.semester}.csv`,
    };
  }

  // PDF stub
  const content = [
    "%PDF-1.4",
    "% Tensora by GreenTensor ESG Report (stub)",
    `% Semester: ${dashboard.semester}`,
    `% Active Students: ${dashboard.activeStudents}`,
    `% Total Carbon: ${dashboard.totalCarbonGco2e.toFixed(4)} gCO2e`,
    `% Certified: ${dashboard.certificationProgress.certified}`,
    "% Real PDF generation requires WeasyPrint or Puppeteer",
  ].join("\n");

  return {
    content,
    contentType: "application/pdf",
    filename: `esg-report-${dashboard.semester}.pdf`,
  };
}
