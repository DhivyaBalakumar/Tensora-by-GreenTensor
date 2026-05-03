import React from "react";
import { colors } from "../../styles/tokens.js";

export interface SkeletonProps { height?: number; count?: number; borderRadius?: number; }

export function Skeleton({ height = 80, count = 3, borderRadius = 8 }: SkeletonProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }} role="status" aria-label="Loading">
      <style>{`@keyframes shimmer{0%,100%{opacity:1}50%{opacity:0.4}}`}</style>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} style={{ height, borderRadius, background: `linear-gradient(90deg,${colors.gray100} 25%,#e8e8e8 50%,${colors.gray100} 75%)`, backgroundSize: "200% 100%", animation: "shimmer 1.5s infinite" }} />
      ))}
    </div>
  );
}
