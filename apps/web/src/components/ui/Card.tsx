import React from "react";
import { colors } from "../../styles/tokens.js";

export interface CardProps { children: React.ReactNode; style?: React.CSSProperties; }

export function Card({ children, style }: CardProps) {
  return (
    <div style={{ background: colors.white, border: `1px solid ${colors.green100}`, borderRadius: "0.75rem", boxShadow: "0 1px 4px rgba(0,0,0,0.06)", padding: "1.25rem 1.5rem", ...style }}>
      {children}
    </div>
  );
}
