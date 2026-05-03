import React from "react";
import { colors } from "../../styles/tokens.js";

export interface BadgeProps {
  children: React.ReactNode;
  variant?: "green" | "blue" | "gray" | "red" | "orange";
  style?: React.CSSProperties;
}

const variants: Record<string, React.CSSProperties> = {
  green: { background: colors.green100, color: colors.green700, border: `1px solid ${colors.green500}` },
  blue: { background: "#E3F2FD", color: colors.blue700, border: `1px solid ${colors.blue400}` },
  gray: { background: colors.gray100, color: colors.gray700, border: "1px solid #BDBDBD" },
  red: { background: "#FFEBEE", color: "#C62828", border: "1px solid #EF9A9A" },
  orange: { background: "#FFF3E0", color: "#E65100", border: "1px solid #FFCC80" },
};

export function Badge({ children, variant = "green", style }: BadgeProps) {
  return (
    <span style={{
      display: "inline-block", padding: "2px 10px", borderRadius: "9999px",
      fontSize: "0.75rem", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em",
      ...variants[variant], ...style,
    }}>
      {children}
    </span>
  );
}
