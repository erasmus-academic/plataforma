"use client";

import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

interface RevealLineProps {
  children: ReactNode;
  revealed: boolean;
  delayMs?: number;
  /**
   * Mask display mode: `"block"` (default) uses `block overflow-hidden`;
   * `"span"` uses `inline-block overflow-hidden align-bottom` (never plain
   * `inline`, which disables `overflow: hidden`).
   */
  as?: "block" | "span";
  className?: string;
}

/** Overflow-hidden mask for vertical line-by-line editorial typography entrances. */
export function RevealLine({
  children,
  revealed,
  delayMs = 0,
  as = "block",
  className,
}: RevealLineProps) {
  return (
    <span
      className={cn(
        as === "span"
          ? "inline-block overflow-hidden align-bottom"
          : "block overflow-hidden",
        "pb-[0.08em] -mb-[0.08em]",
        className,
      )}
    >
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
