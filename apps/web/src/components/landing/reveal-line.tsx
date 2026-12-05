"use client";

import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

interface RevealLineProps {
  children: ReactNode;
  revealed: boolean;
  delayMs?: number;
  className?: string;
}

/** Overflow-hidden mask for vertical line-by-line editorial typography entrances. */
export function RevealLine({
  children,
  revealed,
  delayMs = 0,
  className,
}: RevealLineProps) {
  return (
    <span className={cn("block overflow-hidden", className)}>
      <span
        className="landing-reveal-line"
        data-revealed={revealed ? "true" : "false"}
        style={delayMs > 0 ? { transitionDelay: `${delayMs}ms` } : undefined}
      >
        {children}
      </span>
    </span>
  );
}
