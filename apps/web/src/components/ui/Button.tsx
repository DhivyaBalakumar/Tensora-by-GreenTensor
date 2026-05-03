import React from "react";
import { colors } from "../../styles/tokens.js";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
}

export function Button({ variant = "primary", size = "md", loading = false, children, disabled, style, ...props }: ButtonProps) {
  const base: React.CSSProperties = {
    display: "inline-flex", alignItems: "center", justifyContent: "center",
    fontFamily: "inherit", fontWeight: 600, borderRadius: "0.5rem",
    cursor: disabled || loading ? "not-allowed" : "pointer",
    opacity: disabled || loading ? 0.6 : 1,
    transition: "background 0.15s, color 0.15s",
    border: "none",
  };
  const sizes: Record<string, React.CSSProperties> = {
    sm: { padding: "0.375rem 0.875rem", fontSize: "0.8125rem" },
    md: { padding: "0.625rem 1.25rem", fontSize: "0.9375rem" },
    lg: { padding: "0.75rem 1.75rem", fontSize: "1rem" },
  };
  const variants: Record<string, React.CSSProperties> = {
    primary: { background: colors.green700, color: colors.white },
    secondary: { background: "transparent", color: colors.green700, border: `1.5px solid ${colors.green700}` },
    danger: { background: "#C62828", color: colors.white },
    ghost: { background: "transparent", color: colors.gray700, border: `1px solid ${colors.gray100}` },
  };
  return (
    <button disabled={disabled || loading} style={{ ...base, ...sizes[size], ...variants[variant], ...style }} {...props}>
      {loading ? "Loading…" : children}
    </button>
  );
}
