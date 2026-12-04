"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "../../../lib/utils";
import { isWideStudentPage } from "./navigation";

/**
 * Main landmark of the student frame. The home page uses the full width; the
 * pages that already existed keep their previous reading width until their own
 * section is redesigned (PLAN.md, section 7.3).
 */
export function StudentMain({ children }: { children: ReactNode }) {
  const wide = isWideStudentPage(usePathname());
  return (
    <main
      id="contenido"
      tabIndex={-1}
      className="min-w-0 flex-1 px-4 py-6 focus:outline-none sm:px-8 lg:px-14 lg:py-8"
    >
      <div
        className={cn("mx-auto w-full", wide ? "max-w-[1200px]" : "max-w-3xl")}
      >
        {children}
      </div>
    </main>
  );
}
