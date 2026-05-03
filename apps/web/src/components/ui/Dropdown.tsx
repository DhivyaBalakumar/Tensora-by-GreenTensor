import React from "react";
import { colors } from "../../styles/tokens.js";

export interface DropdownOption { value: string; label: string; }

export interface DropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: DropdownOption[];
  placeholder?: string;
  disabled?: boolean;
  style?: React.CSSProperties;
  "aria-label"?: string;
}

export function Dropdown({ value, onChange, options, placeholder, disabled, style, "aria-label": ariaLabel }: DropdownProps) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      aria-label={ariaLabel}
      style={{
        width: "100%", padding: "0.625rem 0.75rem",
        border: `1px solid ${colors.green100}`, borderRadius: "0.5rem",
        fontSize: "1rem", color: "#212121", background: colors.white,
        outline: "none", cursor: disabled ? "not-allowed" : "pointer",
        boxSizing: "border-box", ...style,
      }}
    >
      {placeholder && <option value="">{placeholder}</option>}
      {options.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
    </select>
  );
}
