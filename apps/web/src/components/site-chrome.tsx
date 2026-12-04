"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Public and team pages keep the simple header and a centred column. The
 * student area brings its own frame (app/estudiante/layout.tsx) with the
 * sidebar and its own <main>, so it renders without this chrome.
 */
export function SiteChrome({
  header,
  children,
}: {
  header: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const ownFrame =
    pathname === "/estudiante" || pathname.startsWith("/estudiante/");
  if (ownFrame) return children;
  return (
    <>
      {header}
      <main
        id="contenido"
        tabIndex={-1}
        className="mx-auto max-w-3xl px-6 py-12 focus:outline-none"
      >
        {children}
      </main>
    </>
  );
}
