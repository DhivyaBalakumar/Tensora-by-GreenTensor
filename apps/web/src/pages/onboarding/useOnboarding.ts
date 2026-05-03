/**
 * useOnboarding — custom hook managing the multi-step onboarding wizard.
 *
 * Steps:
 *   1 — Registration (email + password)
 *   2 — Institution + Department selection
 *   3 — Sustainability onboarding (Green Study Mode opt-in)
 *   4 — Academic calendar upload prompt
 */

import { useState, useCallback } from "react";

const API_BASE = (import.meta.env["VITE_API_BASE_URL"] as string | undefined) ?? "";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface Institution {
  id: string;
  name: string;
}

export interface Department {
  id: string;
  name: string;
}

export interface College {
  id: string;
  name: string;
  departments: Department[];
}

export interface OnboardingFormState {
  email: string;
  password: string;
  confirmPassword: string;
  institutionId: string;
  collegeId: string;
  departmentId: string;
  greenModeEnabled: boolean;
}

export interface OnboardingState {
  step: 1 | 2 | 3 | 4;
  form: OnboardingFormState;
  institutions: Institution[];
  colleges: College[];
  isLoading: boolean;
  error: string | null;
  accessToken: string | null;
}

// ─────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────

export function useOnboarding() {
  const [state, setState] = useState<OnboardingState>({
    step: 1,
    form: {
      email: "",
      password: "",
      confirmPassword: "",
      institutionId: "",
      collegeId: "",
      departmentId: "",
      greenModeEnabled: false,
    },
    institutions: [],
    colleges: [],
    isLoading: false,
    error: null,
    accessToken: null,
  });

  // ── Helpers ──────────────────────────────────

  function setError(error: string | null) {
    setState((prev) => ({ ...prev, error, isLoading: false }));
  }

  function setLoading(isLoading: boolean) {
    setState((prev) => ({ ...prev, isLoading, error: null }));
  }

  function updateForm(fields: Partial<OnboardingFormState>) {
    setState((prev) => ({ ...prev, form: { ...prev.form, ...fields } }));
  }

  // ── Step navigation ───────────────────────────

  const goNext = useCallback(() => {
    setState((prev) => ({
      ...prev,
      step: Math.min(prev.step + 1, 4) as 1 | 2 | 3 | 4,
      error: null,
    }));
  }, []);

  const goBack = useCallback(() => {
    setState((prev) => ({
      ...prev,
      step: Math.max(prev.step - 1, 1) as 1 | 2 | 3 | 4,
      error: null,
    }));
  }, []);

  // ── Step 1: Register ──────────────────────────

  const submitRegistration = useCallback(async () => {
    const { email, password, confirmPassword } = state.form;

    if (!email || !password || !confirmPassword) {
      setError("All fields are required.");
      return;
    }
    if (password.length < 12) {
      setError("Password must be at least 12 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/v1/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      if (!res.ok) {
        const data = (await res.json()) as { error?: { message?: string } };
        throw new Error(data.error?.message ?? "Registration failed.");
      }

      // After registration, log in to get tokens
      const loginRes = await fetch(`${API_BASE}/api/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      if (!loginRes.ok) {
        const data = (await loginRes.json()) as { error?: { message?: string } };
        throw new Error(data.error?.message ?? "Login after registration failed.");
      }

      const loginData = (await loginRes.json()) as { accessToken: string };

      setState((prev) => ({
        ...prev,
        isLoading: false,
        error: null,
        accessToken: loginData.accessToken,
        step: 2,
      }));

      // Pre-fetch institutions for step 2
      void fetchInstitutions(loginData.accessToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : "An unexpected error occurred.");
    }
  }, [state.form]);

  // ── Step 2: Fetch institutions ────────────────

  const fetchInstitutions = useCallback(async (token?: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/v1/onboarding/institutions`);
      if (!res.ok) throw new Error("Failed to load institutions.");
      const data = (await res.json()) as { institutions: Institution[] };
      setState((prev) => ({
        ...prev,
        institutions: data.institutions,
        isLoading: false,
        error: null,
        ...(token !== undefined ? { accessToken: token } : {}),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load institutions.");
    }
  }, []);

  const fetchColleges = useCallback(async (institutionId: string) => {
    if (!institutionId) return;
    setLoading(true);
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/onboarding/departments?institutionId=${encodeURIComponent(institutionId)}`,
      );
      if (!res.ok) throw new Error("Failed to load departments.");
      const data = (await res.json()) as { colleges: College[] };
      setState((prev) => ({
        ...prev,
        colleges: data.colleges,
        isLoading: false,
        error: null,
        form: { ...prev.form, institutionId, collegeId: "", departmentId: "" },
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load departments.");
    }
  }, []);

  const submitProfile = useCallback(async () => {
    const { institutionId, collegeId, departmentId } = state.form;

    if (!institutionId || !collegeId || !departmentId) {
      setError("Please select an institution, college, and department.");
      return;
    }

    if (!state.accessToken) {
      setError("Session expired. Please refresh and try again.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/v1/onboarding/profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${state.accessToken}`,
        },
        body: JSON.stringify({
          userRole: "student",
          institutionId,
          collegeId,
          departmentId,
        }),
      });

      if (!res.ok) {
        const data = (await res.json()) as { error?: { message?: string } };
        throw new Error(data.error?.message ?? "Failed to save profile.");
      }

      setState((prev) => ({ ...prev, isLoading: false, error: null, step: 3 }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "An unexpected error occurred.");
    }
  }, [state.form, state.accessToken]);

  // ── Step 3: Green Study Mode ──────────────────

  const toggleGreenMode = useCallback((enabled: boolean) => {
    updateForm({ greenModeEnabled: enabled });
  }, []);

  const submitSustainabilityStep = useCallback(() => {
    // Green mode preference is stored locally for now;
    // it will be persisted when the sustainability service is implemented.
    setState((prev) => ({ ...prev, step: 4, error: null }));
  }, []);

  // ── Step 4: Calendar upload prompt ───────────

  const finishOnboarding = useCallback(() => {
    // Redirect to dashboard — handled by the page component via React Router.
  }, []);

  return {
    state,
    updateForm,
    goNext,
    goBack,
    submitRegistration,
    fetchInstitutions,
    fetchColleges,
    submitProfile,
    toggleGreenMode,
    submitSustainabilityStep,
    finishOnboarding,
  };
}
