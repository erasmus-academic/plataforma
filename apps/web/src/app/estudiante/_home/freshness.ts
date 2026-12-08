/**
 * How old the analysis in view is (M6-04 polish): «Analizado hace 2 horas».
 * The unit and value are chosen here; the words come from
 * Intl.RelativeTimeFormat in Spanish, so nothing is hand-written per unit.
 */

export type Age =
  | { kind: "ahora" }
  | { kind: "relativa"; value: number; unit: Intl.RelativeTimeFormatUnit };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function ageOf(iso: string, now: Date): Age | null {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  // A clock a little ahead of the database still reads «ahora mismo».
  const elapsed = Math.max(0, now.getTime() - at);
  if (elapsed < MINUTE) return { kind: "ahora" };
  if (elapsed < HOUR)
    return {
      kind: "relativa",
      value: -Math.floor(elapsed / MINUTE),
      unit: "minute",
    };
  if (elapsed < DAY)
    return {
      kind: "relativa",
      value: -Math.floor(elapsed / HOUR),
      unit: "hour",
    };
  if (elapsed < 30 * DAY)
    return { kind: "relativa", value: -Math.floor(elapsed / DAY), unit: "day" };
  if (elapsed < 365 * DAY)
    return {
      kind: "relativa",
      value: -Math.floor(elapsed / (30 * DAY)),
      unit: "month",
    };
  return {
    kind: "relativa",
    value: -Math.floor(elapsed / (365 * DAY)),
    unit: "year",
  };
}

const relative = new Intl.RelativeTimeFormat("es", { numeric: "auto" });

/** «hace 2 horas», «ayer», «hace 3 días»; null when there is no date. */
export function formatAge(age: Age | null): string | null {
  if (!age) return null;
  return age.kind === "ahora" ? null : relative.format(age.value, age.unit);
}
