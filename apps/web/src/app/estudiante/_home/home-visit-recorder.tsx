"use client";

import { useEffect } from "react";

/**
 * Records that the student looked at their home (M6-08). From the browser,
 * once per page view, so a link prefetch never counts as a visit. Failing to
 * record only makes the next «Desde tu última visita» less precise.
 */
export function HomeVisitRecorder() {
  useEffect(() => {
    fetch("/api/estudiante/inicio/visita", {
      method: "POST",
      keepalive: true,
    }).catch(() => {});
  }, []);
  return null;
}
