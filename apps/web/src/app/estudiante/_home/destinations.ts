import { parseExactDecimalUnits } from "@ea/engine";
import { formatCredits } from "./hero";
import type { Decimal, HomeDestination, StudentHome } from "./types";

/**
 * View model of block 3 of the student home (M6-04): the destination tabs and
 * the credit balance of the destination in focus (ficha, section 5.4).
 * Credits stay exact decimal strings; floats are only used for bar widths.
 */

export type TabMetric =
  | { kind: "resultado"; recommended: Decimal; total: Decimal; review: boolean }
  | { kind: "parcial" }
  | { kind: "analizando" }
  | { kind: "fallido" }
  | { kind: "sin_analisis" };

export type DestinationTab = {
  id: string;
  name: string;
  href: string;
  current: boolean;
  metric: TabMetric;
};

export type Sign = "negative" | "zero" | "positive";

/** Segments of the stacked bar, always in this order (ficha, section 5.4). */
export type SegmentKind =
  | "recomendada"
  | "condicional"
  | "sin_evaluar"
  | "sin_cubrir";

export type BalanceSegment = {
  kind: SegmentKind;
  credits: Decimal;
  /** Relative width for the bar (layout only, never shown as a number). */
  weight: number;
};

export type Balance =
  | {
      kind: "resultado";
      destination: string;
      segments: BalanceSegment[];
      origin: Decimal;
      destinationCredits: Decimal;
      /** Signed difference destination − origin, exact. */
      difference: { sign: Sign; value: Decimal };
      partial: boolean;
    }
  | { kind: "analizando"; destination: string }
  | { kind: "fallido"; destination: string }
  | {
      kind: "sin_analisis";
      destination: string;
      coverage: "disponible" | "parcial" | "sin_guias" | "desconocida";
    };

function metricOf(d: HomeDestination, total: Decimal): TabMetric {
  const a = d.analysis;
  if (!a) return { kind: "sin_analisis" };
  if (a.status === "queued" || a.status === "running")
    return { kind: "analizando" };
  if (a.status === "failed" || !d.totals) return { kind: "fallido" };
  if (a.isPartial) return { kind: "parcial" };
  return {
    kind: "resultado",
    recommended: d.totals.recomendada,
    total,
    review: a.status === "needs_review",
  };
}

export function destinationTabs(home: StudentHome): DestinationTab[] {
  const total = home.origin?.creditsTotal ?? "0";
  return home.destinations.map((d) => ({
    id: d.institutionId,
    name: d.name,
    href: `/estudiante?${new URLSearchParams({ destino: d.institutionId })}`,
    current: d.institutionId === home.focus.destinationId,
    metric: metricOf(d, total),
  }));
}

/** Exact signed difference `left − right` of two decimal strings. */
export function exactDifference(
  left: Decimal,
  right: Decimal,
): { sign: Sign; value: Decimal } {
  const a = parseExactDecimalUnits(left);
  const b = parseExactDecimalUnits(right);
  const units = a - b;
  const abs = units < 0n ? -units : units;
  const sign: Sign =
    units === 0n ? "zero" : units < 0n ? "negative" : "positive";
  const scale = 10n ** 18n;
  const whole = abs / scale;
  const fraction = (abs % scale)
    .toString()
    .padStart(18, "0")
    .replace(/0+$/, "");
  return { sign, value: fraction ? `${whole}.${fraction}` : `${whole}` };
}

function weightOf(value: Decimal): number {
  return Number(value);
}

export function balanceFor(home: StudentHome): Balance | null {
  const focus = home.destinations.find(
    (d) => d.institutionId === home.focus.destinationId,
  );
  if (!focus) return null;
  const destination = focus.name;
  const a = focus.analysis;
  if (!a)
    return {
      kind: "sin_analisis",
      destination,
      coverage: focus.coverage ?? "desconocida",
    };
  if (a.status === "queued" || a.status === "running")
    return { kind: "analizando", destination };
  if (a.status === "failed" || !focus.totals)
    return { kind: "fallido", destination };

  const t = focus.totals;
  const all: [SegmentKind, Decimal][] = [
    ["recomendada", t.recomendada],
    ["condicional", t.condicional],
    ["sin_evaluar", t.sinEvaluar],
    ["sin_cubrir", t.sinBloque],
  ];
  const origin = home.origin?.creditsTotal ?? "0";
  return {
    kind: "resultado",
    destination,
    segments: all
      .filter(([, credits]) => parseExactDecimalUnits(credits) > 0n)
      .map(([kind, credits]) => ({ kind, credits, weight: weightOf(credits) })),
    origin,
    destinationCredits: t.destino,
    difference: exactDifference(t.destino, origin),
    partial: a.isPartial,
  };
}

/** Figures of the balance keep one decimal, as in the canvas: "30,0", "6,5". */
export function formatBalanceCredits(value: Decimal): string {
  const text = formatCredits(value);
  return text.includes(",") ? text : `${text},0`;
}
