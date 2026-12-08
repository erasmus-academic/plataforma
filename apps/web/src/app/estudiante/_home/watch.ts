import type { StudentHome } from "./types";

/** An analysis the home is waiting for (M6-04 polish). */
export type WatchedAnalysis = { analysisId: string; destination: string };

/** Destinations whose latest analysis is still queued or running. */
export function watchedAnalyses(home: StudentHome): WatchedAnalysis[] {
  return home.destinations.flatMap((d) =>
    d.analysis &&
    (d.analysis.status === "queued" || d.analysis.status === "running")
      ? [{ analysisId: d.analysis.id, destination: d.name }]
      : [],
  );
}

/** 4 s during the first minute, then 10 s, then 30 s after five minutes. */
export function pollDelay(elapsedMs: number): number {
  if (elapsedMs < 60_000) return 4_000;
  if (elapsedMs < 300_000) return 10_000;
  return 30_000;
}
