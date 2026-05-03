/**
 * OnboardingPage — multi-step onboarding wizard for Tensora by GreenTensor.
 *
 * Step 1: Registration (email + password, min 12 chars, confirm password)
 * Step 2: Institution dropdown → dependent College/Department dropdowns
 * Step 3: Sustainability onboarding (carbon comparison, Green Study Mode opt-in)
 * Step 4: Academic calendar upload prompt (UI shell)
 */

import React, { useEffect, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";

import { colors } from "../../styles/tokens.js";
import { useOnboarding } from "./useOnboarding.js";

// ─────────────────────────────────────────────
// Shared style helpers
// ─────────────────────────────────────────────

const styles = {
  page: {
    minHeight: "100vh",
    background: colors.white,
    display: "flex",
    flexDirection: "column" as const,
    alignItems: "center",
    justifyContent: "center",
    fontFamily: "system-ui, -apple-system, sans-serif",
    padding: "2rem 1rem",
  } satisfies CSSProperties,

  card: {
    background: colors.white,
    border: `1px solid ${colors.green100}`,
    borderRadius: "0.75rem",
    boxShadow: "0 4px 16px rgba(0,0,0,0.08)",
    padding: "2.5rem 2rem",
    width: "100%",
    maxWidth: "480px",
  } satisfies CSSProperties,

  logo: {
    fontSize: "1.5rem",
    fontWeight: 700,
    color: colors.green700,
    marginBottom: "0.25rem",
    textAlign: "center" as const,
  } satisfies CSSProperties,

  tagline: {
    fontSize: "0.875rem",
    color: colors.gray700,
    textAlign: "center" as const,
    marginBottom: "2rem",
  } satisfies CSSProperties,

  stepIndicator: {
    display: "flex",
    justifyContent: "center",
    gap: "0.5rem",
    marginBottom: "2rem",
  } satisfies CSSProperties,

  stepDot: (active: boolean, done: boolean): CSSProperties => ({
    width: "0.625rem",
    height: "0.625rem",
    borderRadius: "50%",
    background: done ? colors.green500 : active ? colors.green700 : colors.green100,
    transition: "background 0.2s",
  }),

  heading: {
    fontSize: "1.25rem",
    fontWeight: 600,
    color: colors.green900,
    marginBottom: "1.5rem",
  } satisfies CSSProperties,

  label: {
    display: "block",
    fontSize: "0.875rem",
    fontWeight: 500,
    color: colors.gray700,
    marginBottom: "0.375rem",
  } satisfies CSSProperties,

  input: {
    width: "100%",
    padding: "0.625rem 0.75rem",
    border: `1px solid ${colors.green100}`,
    borderRadius: "0.5rem",
    fontSize: "1rem",
    color: "#212121",
    background: colors.white,
    outline: "none",
    boxSizing: "border-box" as const,
    marginBottom: "1rem",
  } satisfies CSSProperties,

  select: {
    width: "100%",
    padding: "0.625rem 0.75rem",
    border: `1px solid ${colors.green100}`,
    borderRadius: "0.5rem",
    fontSize: "1rem",
    color: "#212121",
    background: colors.white,
    outline: "none",
    boxSizing: "border-box" as const,
    marginBottom: "1rem",
    cursor: "pointer",
  } satisfies CSSProperties,

  primaryButton: {
    width: "100%",
    padding: "0.75rem",
    background: colors.green700,
    color: colors.white,
    border: "none",
    borderRadius: "0.5rem",
    fontSize: "1rem",
    fontWeight: 600,
    cursor: "pointer",
    marginTop: "0.5rem",
  } satisfies CSSProperties,

  secondaryButton: {
    width: "100%",
    padding: "0.75rem",
    background: "transparent",
    color: colors.green700,
    border: `1px solid ${colors.green700}`,
    borderRadius: "0.5rem",
    fontSize: "1rem",
    fontWeight: 500,
    cursor: "pointer",
    marginTop: "0.5rem",
  } satisfies CSSProperties,

  errorBox: {
    background: "#FFEBEE",
    border: "1px solid #EF9A9A",
    borderRadius: "0.5rem",
    padding: "0.75rem 1rem",
    color: "#C62828",
    fontSize: "0.875rem",
    marginBottom: "1rem",
  } satisfies CSSProperties,

  fieldGroup: {
    marginBottom: "0.25rem",
  } satisfies CSSProperties,
};

// ─────────────────────────────────────────────
// Step indicator
// ─────────────────────────────────────────────

function StepIndicator({ current }: { current: number }) {
  return (
    <div style={styles.stepIndicator} role="progressbar" aria-valuenow={current} aria-valuemin={1} aria-valuemax={4}>
      {[1, 2, 3, 4].map((n) => (
        <div
          key={n}
          style={styles.stepDot(n === current, n < current)}
          aria-label={`Step ${n}${n === current ? " (current)" : n < current ? " (completed)" : ""}`}
        />
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────
// Step 1 — Registration
// ─────────────────────────────────────────────

function Step1Registration({
  form,
  updateForm,
  onSubmit,
  isLoading,
  error,
}: {
  form: ReturnType<typeof useOnboarding>["state"]["form"];
  updateForm: ReturnType<typeof useOnboarding>["updateForm"];
  onSubmit: () => void;
  isLoading: boolean;
  error: string | null;
}) {
  return (
    <>
      <h2 style={styles.heading}>Create your account</h2>

      {error && <div style={styles.errorBox} role="alert">{error}</div>}

      <div style={styles.fieldGroup}>
        <label htmlFor="email" style={styles.label}>Email address</label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          value={form.email}
          onChange={(e) => updateForm({ email: e.target.value })}
          placeholder="you@university.edu"
          style={styles.input}
          disabled={isLoading}
        />
      </div>

      <div style={styles.fieldGroup}>
        <label htmlFor="password" style={styles.label}>Password (min 12 characters)</label>
        <input
          id="password"
          type="password"
          autoComplete="new-password"
          value={form.password}
          onChange={(e) => updateForm({ password: e.target.value })}
          placeholder="••••••••••••"
          style={styles.input}
          disabled={isLoading}
        />
      </div>

      <div style={styles.fieldGroup}>
        <label htmlFor="confirmPassword" style={styles.label}>Confirm password</label>
        <input
          id="confirmPassword"
          type="password"
          autoComplete="new-password"
          value={form.confirmPassword}
          onChange={(e) => updateForm({ confirmPassword: e.target.value })}
          placeholder="••••••••••••"
          style={styles.input}
          disabled={isLoading}
        />
      </div>

      <button
        style={styles.primaryButton}
        onClick={onSubmit}
        disabled={isLoading}
        aria-busy={isLoading}
      >
        {isLoading ? "Creating account…" : "Create account"}
      </button>

      <p style={{ textAlign: "center", marginTop: "1rem", fontSize: "0.875rem", color: colors.gray700 }}>
        Already have an account?{" "}
        <a href="/login" style={{ color: colors.blue700 }}>Sign in</a>
      </p>
    </>
  );
}

// ─────────────────────────────────────────────
// Step 2 — Institution + Department
// ─────────────────────────────────────────────

function Step2Institution({
  form,
  institutions,
  colleges,
  updateForm,
  fetchColleges,
  onSubmit,
  onBack,
  isLoading,
  error,
}: {
  form: ReturnType<typeof useOnboarding>["state"]["form"];
  institutions: ReturnType<typeof useOnboarding>["state"]["institutions"];
  colleges: ReturnType<typeof useOnboarding>["state"]["colleges"];
  updateForm: ReturnType<typeof useOnboarding>["updateForm"];
  fetchColleges: ReturnType<typeof useOnboarding>["fetchColleges"];
  onSubmit: () => void;
  onBack: () => void;
  isLoading: boolean;
  error: string | null;
}) {
  // Flatten departments for the selected college
  const selectedCollege = colleges.find((c) => c.id === form.collegeId);
  const departments = selectedCollege?.departments ?? [];

  function handleInstitutionChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const id = e.target.value;
    if (id) void fetchColleges(id);
    else updateForm({ institutionId: "", collegeId: "", departmentId: "" });
  }

  function handleCollegeChange(e: React.ChangeEvent<HTMLSelectElement>) {
    updateForm({ collegeId: e.target.value, departmentId: "" });
  }

  return (
    <>
      <h2 style={styles.heading}>Your institution</h2>

      {error && <div style={styles.errorBox} role="alert">{error}</div>}

      <div style={styles.fieldGroup}>
        <label htmlFor="institution" style={styles.label}>Institution</label>
        <select
          id="institution"
          value={form.institutionId}
          onChange={handleInstitutionChange}
          style={styles.select}
          disabled={isLoading}
        >
          <option value="">Select your institution…</option>
          {institutions.map((inst) => (
            <option key={inst.id} value={inst.id}>{inst.name}</option>
          ))}
        </select>
      </div>

      <div style={styles.fieldGroup}>
        <label htmlFor="college" style={styles.label}>College / Faculty</label>
        <select
          id="college"
          value={form.collegeId}
          onChange={handleCollegeChange}
          style={styles.select}
          disabled={isLoading || !form.institutionId}
        >
          <option value="">Select your college…</option>
          {colleges.map((col) => (
            <option key={col.id} value={col.id}>{col.name}</option>
          ))}
        </select>
      </div>

      <div style={styles.fieldGroup}>
        <label htmlFor="department" style={styles.label}>Department</label>
        <select
          id="department"
          value={form.departmentId}
          onChange={(e) => updateForm({ departmentId: e.target.value })}
          style={styles.select}
          disabled={isLoading || !form.collegeId}
        >
          <option value="">Select your department…</option>
          {departments.map((dept) => (
            <option key={dept.id} value={dept.id}>{dept.name}</option>
          ))}
        </select>
      </div>

      <button
        style={styles.primaryButton}
        onClick={onSubmit}
        disabled={isLoading || !form.institutionId || !form.collegeId || !form.departmentId}
        aria-busy={isLoading}
      >
        {isLoading ? "Saving…" : "Continue"}
      </button>
      <button style={styles.secondaryButton} onClick={onBack} disabled={isLoading}>
        Back
      </button>
    </>
  );
}

// ─────────────────────────────────────────────
// Step 3 — Sustainability onboarding
// ─────────────────────────────────────────────

function Step3Sustainability({
  greenModeEnabled,
  onToggleGreenMode,
  onSubmit,
  onBack,
}: {
  greenModeEnabled: boolean;
  onToggleGreenMode: (v: boolean) => void;
  onSubmit: () => void;
  onBack: () => void;
}) {
  const comparisonCard: CSSProperties = {
    flex: 1,
    borderRadius: "0.5rem",
    padding: "1rem",
    textAlign: "center",
  };

  return (
    <>
      <h2 style={styles.heading}>Study smarter, greener</h2>

      {/* Carbon comparison */}
      <div style={{ display: "flex", gap: "0.75rem", marginBottom: "1.25rem" }}>
        <div style={{ ...comparisonCard, background: "#FFF3E0", border: "1px solid #FFCC80" }}>
          <div style={{ fontSize: "1.5rem", marginBottom: "0.25rem" }}>📚</div>
          <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "#E65100", marginBottom: "0.25rem" }}>
            Traditional study tools
          </div>
          <div style={{ fontSize: "1.25rem", fontWeight: 700, color: "#BF360C" }}>
            ~2.4 kg CO₂
          </div>
          <div style={{ fontSize: "0.75rem", color: colors.gray700 }}>per semester</div>
        </div>

        <div style={{ ...comparisonCard, background: colors.green100, border: `1px solid ${colors.green500}` }}>
          <div style={{ fontSize: "1.5rem", marginBottom: "0.25rem" }}>🌿</div>
          <div style={{ fontSize: "0.75rem", fontWeight: 600, color: colors.green700, marginBottom: "0.25rem" }}>
            Tensora by GreenTensor
          </div>
          <div style={{ fontSize: "1.25rem", fontWeight: 700, color: colors.green900 }}>
            ~0.3 kg CO₂
          </div>
          <div style={{ fontSize: "0.75rem", color: colors.gray700 }}>per semester</div>
        </div>
      </div>

      {/* Water usage */}
      <div style={{
        background: "#E3F2FD",
        border: "1px solid #90CAF9",
        borderRadius: "0.5rem",
        padding: "0.75rem 1rem",
        marginBottom: "1.25rem",
        fontSize: "0.875rem",
        color: colors.blue900,
      }}>
        💧 GreenTensor uses <strong>85% less cooling water</strong> than conventional AI infrastructure.
      </div>

      {/* Green Study Mode toggle */}
      <div style={{
        background: colors.gray100,
        borderRadius: "0.5rem",
        padding: "1rem",
        marginBottom: "1.25rem",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.5rem" }}>
          <span style={{ fontWeight: 600, color: colors.green900, fontSize: "0.9375rem" }}>
            🌿 Green Study Mode
          </span>
          <button
            role="switch"
            aria-checked={greenModeEnabled}
            onClick={() => onToggleGreenMode(!greenModeEnabled)}
            style={{
              width: "3rem",
              height: "1.625rem",
              borderRadius: "9999px",
              border: "none",
              background: greenModeEnabled ? colors.green500 : "#BDBDBD",
              cursor: "pointer",
              position: "relative",
              transition: "background 0.2s",
              flexShrink: 0,
            }}
            aria-label="Toggle Green Study Mode"
          >
            <span style={{
              position: "absolute",
              top: "0.1875rem",
              left: greenModeEnabled ? "1.4375rem" : "0.1875rem",
              width: "1.25rem",
              height: "1.25rem",
              borderRadius: "50%",
              background: colors.white,
              transition: "left 0.2s",
              boxShadow: "0 1px 3px rgba(0,0,0,0.2)",
            }} />
          </button>
        </div>
        <p style={{ fontSize: "0.8125rem", color: colors.gray700, margin: 0 }}>
          Defers non-urgent AI tasks to low-carbon grid windows, reducing your footprint without slowing your studies.
        </p>
      </div>

      {/* Powered by badge */}
      <div style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.375rem",
        background: colors.green100,
        border: `1px solid ${colors.green500}`,
        borderRadius: "9999px",
        padding: "0.375rem 0.875rem",
        fontSize: "0.8125rem",
        fontWeight: 600,
        color: colors.green900,
        marginBottom: "1.5rem",
      }}>
        🌿 Powered by Carbon-Efficient AI
      </div>

      <button style={styles.primaryButton} onClick={onSubmit}>
        Continue
      </button>
      <button style={styles.secondaryButton} onClick={onBack}>
        Back
      </button>
    </>
  );
}

// ─────────────────────────────────────────────
// Step 4 — Academic calendar upload prompt
// ─────────────────────────────────────────────

function Step4CalendarUpload({
  onFinish,
  onBack,
}: {
  onFinish: () => void;
  onBack: () => void;
}) {
  return (
    <>
      <h2 style={styles.heading}>Upload your academic calendar</h2>

      <div style={{
        border: `2px dashed ${colors.green500}`,
        borderRadius: "0.75rem",
        padding: "2.5rem 1.5rem",
        textAlign: "center",
        marginBottom: "1.5rem",
        background: colors.gray100,
      }}>
        <div style={{ fontSize: "2.5rem", marginBottom: "0.75rem" }}>📅</div>
        <p style={{ fontWeight: 600, color: colors.green900, marginBottom: "0.375rem" }}>
          Drop your calendar file here
        </p>
        <p style={{ fontSize: "0.875rem", color: colors.gray700, marginBottom: "1rem" }}>
          Supports PDF, image (JPEG/PNG), or iCalendar (.ics) files
        </p>
        <button
          style={{
            padding: "0.5rem 1.25rem",
            background: colors.green700,
            color: colors.white,
            border: "none",
            borderRadius: "0.5rem",
            fontSize: "0.9375rem",
            fontWeight: 500,
            cursor: "not-allowed",
            opacity: 0.7,
          }}
          disabled
          title="File upload coming in Phase 4"
        >
          Browse files
        </button>
      </div>

      <p style={{ fontSize: "0.8125rem", color: colors.gray700, textAlign: "center", marginBottom: "1.5rem" }}>
        You can skip this step and upload your calendar later from the dashboard.
      </p>

      <button style={styles.primaryButton} onClick={onFinish}>
        Go to dashboard
      </button>
      <button style={styles.secondaryButton} onClick={onBack}>
        Back
      </button>
    </>
  );
}

// ─────────────────────────────────────────────
// Main page
// ─────────────────────────────────────────────

export function OnboardingPage() {
  const navigate = useNavigate();
  const {
    state,
    updateForm,
    goBack,
    submitRegistration,
    fetchInstitutions,
    fetchColleges,
    submitProfile,
    toggleGreenMode,
    submitSustainabilityStep,
  } = useOnboarding();

  // Load institutions when entering step 2
  useEffect(() => {
    if (state.step === 2 && state.institutions.length === 0) {
      void fetchInstitutions();
    }
  }, [state.step, state.institutions.length, fetchInstitutions]);

  function handleFinish() {
    navigate("/");
  }

  return (
    <div style={styles.page}>
      <div style={styles.card}>
        <div style={styles.logo}>Tensora by GreenTensor</div>
        <div style={styles.tagline}>AI-powered semester study planner</div>

        <StepIndicator current={state.step} />

        {state.step === 1 && (
          <Step1Registration
            form={state.form}
            updateForm={updateForm}
            onSubmit={() => void submitRegistration()}
            isLoading={state.isLoading}
            error={state.error}
          />
        )}

        {state.step === 2 && (
          <Step2Institution
            form={state.form}
            institutions={state.institutions}
            colleges={state.colleges}
            updateForm={updateForm}
            fetchColleges={fetchColleges}
            onSubmit={() => void submitProfile()}
            onBack={goBack}
            isLoading={state.isLoading}
            error={state.error}
          />
        )}

        {state.step === 3 && (
          <Step3Sustainability
            greenModeEnabled={state.form.greenModeEnabled}
            onToggleGreenMode={toggleGreenMode}
            onSubmit={submitSustainabilityStep}
            onBack={goBack}
          />
        )}

        {state.step === 4 && (
          <Step4CalendarUpload
            onFinish={handleFinish}
            onBack={goBack}
          />
        )}
      </div>
    </div>
  );
}

export default OnboardingPage;
