export function normalizeLine(raw: string): string {
  return raw
    .replace(/\u00a0/g, " ")
    .replace(/[\t\r\f\v]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();
}
