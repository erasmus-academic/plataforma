import type { MobilityPeriod, ProposalBlockStatus } from "@ea/mobility";

// Client components cannot import `@ea/mobility` values (it reaches the
// database), so the enum values are restated here and type-checked against it.
export const PERIOD_OPTIONS = [
  "S1",
  "S2",
  "anual",
  "desconocido",
] as const satisfies readonly MobilityPeriod[];

export const BLOCK_STATUS_OPTIONS = [
  "recomendada",
  "condicional",
  "sin_evaluar",
] as const satisfies readonly ProposalBlockStatus[];

export const SELECT_CLASS =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

/** Only http(s) URLs are rendered as links to an original source. */
export function safeSourceHref(url: string | null): string | null {
  if (!url || /\s/.test(url)) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? url
      : null;
  } catch {
    return null;
  }
}
