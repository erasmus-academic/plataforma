const DECIMAL_SCALE = 18;
const SCALE_FACTOR = 10n ** BigInt(DECIMAL_SCALE);
const EXACT_DECIMAL_RE = /^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,18})?$/;

export class ExactCreditError extends Error {
  override name = "ExactCreditError";
}

// The catalogue accepts arbitrary positive decimals. Stored analysis totals
// and the rule evaluator both require an exact scale of at most 18.
export function hasRepresentableCredits(
  edition:
    | {
        creditsValue: string;
        creditsSystem: string;
      }
    | undefined,
): boolean {
  return (
    !!edition &&
    !!edition.creditsSystem.trim() &&
    EXACT_DECIMAL_RE.test(edition.creditsValue.trim()) &&
    /[1-9]/.test(edition.creditsValue)
  );
}

/**
 * Parses a non-negative decimal string into exact scaled BigInt units (10^-18).
 * Never uses IEEE-754 floating-point arithmetic (DOMINIO lesson 2).
 */
export function parseExactDecimalUnits(raw: string): bigint {
  const value = raw.trim();
  if (!EXACT_DECIMAL_RE.test(value)) {
    throw new ExactCreditError(`Invalid exact decimal credit value: "${raw}"`);
  }
  const [whole, fraction = ""] = value.split(".");
  return BigInt(`${whole}${fraction.padEnd(DECIMAL_SCALE, "0")}`);
}

/**
 * Formats non-negative scaled BigInt units back into a canonical decimal string
 * with no trailing decimal zeros (e.g. "6", "4.35", "1.1", "0").
 */
export function formatExactDecimalUnits(units: bigint): string {
  if (units < 0n) {
    throw new ExactCreditError("Credit total cannot be negative");
  }
  const whole = units / SCALE_FACTOR;
  const remainder = units % SCALE_FACTOR;
  if (remainder === 0n) {
    return whole.toString();
  }
  const fraction = remainder
    .toString()
    .padStart(DECIMAL_SCALE, "0")
    .replace(/0+$/, "");
  return `${whole.toString()}.${fraction}`;
}

/**
 * Sums exact decimal credit strings using BigInt scaled arithmetic.
 * Returns `"0"` for an empty list.
 */
export function sumExactCredits(amounts: readonly string[]): string {
  let total = 0n;
  for (const amount of amounts) {
    total += parseExactDecimalUnits(amount);
  }
  return formatExactDecimalUnits(total);
}

/** Compares two exact decimal credit strings (`-1`, `0`, or `1`). */
export function compareExactCredits(left: string, right: string): -1 | 0 | 1 {
  const a = parseExactDecimalUnits(left);
  const b = parseExactDecimalUnits(right);
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export type CreditSystemSumResult = {
  total: string;
  system: string;
  mixedSystems: boolean;
  systems: string[];
};

/**
 * Sums exact credits for a non-empty list of editions and detects whether all
 * items share the same credit system. Never converts implicitly between systems
 * (ARQUITECTURA invariant 1).
 */
export function sumEditionCredits(
  items: readonly { creditsValue: string; creditsSystem: string }[],
): CreditSystemSumResult {
  if (items.length === 0) {
    throw new ExactCreditError("Cannot sum credits of an empty edition list");
  }
  const systems = [...new Set(items.map((item) => item.creditsSystem.trim()))]
    .filter((system) => system.length > 0)
    .sort();
  if (systems.length === 0) {
    throw new ExactCreditError("Credits system must be non-empty");
  }
  const total = sumExactCredits(items.map((item) => item.creditsValue));
  const mixedSystems = systems.length > 1;
  return {
    total,
    system: mixedSystems ? "mixed" : (systems[0] ?? "mixed"),
    mixedSystems,
    systems,
  };
}
