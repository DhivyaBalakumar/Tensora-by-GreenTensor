import React from "react";
import { colors } from "../../styles/tokens.js";

export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
}

export function Toggle({ checked, onChange, label, disabled = false }: ToggleProps) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
      <button
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        style={{
          width: "3rem", height: "1.625rem", borderRadius: "9999px", border: "none",
          background: checked ? colors.green500 : "#BDBDBD",
          cursor: disabled ? "not-allowed" : "pointer",
          position: "relative", transition: "background 0.2s", flexShrink: 0,
          opacity: disabled ? 0.6 : 1,
        }}
      >
        <span style={{
          position: "absolute", top: "0.1875rem",
          left: checked ? "1.4375rem" : "0.1875rem",
          width: "1.25rem", height: "1.25rem", borderRadius: "50%",
          background: colors.white, transition: "left 0.2s",
          boxShadow: "0 1px 3px rgba(0,0,0,0.2)",
        }} />
      </button>
      {label && <span style={{ fontSize: "0.875rem", color: colors.gray700 }}>{label}</span>}
    </div>
  );
}
