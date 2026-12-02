import { z } from "zod";
import type { AiPortConfig } from "./types.ts";

const MICRO_EUR_PER_EUR = 1_000_000n;
const RATIO_SCALE = 10_000;

const aiEnabledSchema = z
  .string()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value.trim() === "") return false;
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
    ctx.addIssue({
      code: "custom",
      message: 'AI_ENABLED must be "true" or "false"',
    });
    return z.NEVER;
  });

const monthlyBudgetSchema = z
  .string()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value.trim() === "") return 0;
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      ctx.addIssue({
        code: "custom",
        message:
          "AI_MONTHLY_BUDGET_MICRO_EUR must be a non-negative integer in micro-euros",
      });
      return z.NEVER;
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      ctx.addIssue({
        code: "custom",
        message: "AI_MONTHLY_BUDGET_MICRO_EUR must be a safe integer >= 0",
      });
      return z.NEVER;
    }
    return parsed;
  });

const warningRatioSchema = z
  .string()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value.trim() === "") return 0.8;
    const trimmed = value.trim();
    if (!/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(trimmed)) {
      ctx.addIssue({
        code: "custom",
        message:
          "AI_BUDGET_WARNING_RATIO must be a finite decimal in (0, 1]",
      });
      return z.NEVER;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 1) {
      ctx.addIssue({
        code: "custom",
        message: "AI_BUDGET_WARNING_RATIO must be > 0 and <= 1",
      });
      return z.NEVER;
    }
    return parsed;
  });

const aiPortEnvSchema = z.object({
  AI_ENABLED: aiEnabledSchema,
  AI_MONTHLY_BUDGET_MICRO_EUR: monthlyBudgetSchema,
  AI_BUDGET_WARNING_RATIO: warningRatioSchema,
});

/**
 * Reads and validates AI port configuration from environment variables.
 * Defaults to disabled (`AI_ENABLED=false`) and 0 EUR monthly cap (fail closed).
 */
export function readAiPortEnv(
  env: Record<string, string | undefined> = process.env,
): AiPortConfig {
  const parsed = aiPortEnvSchema.parse(env);
  return {
    aiEnabled: parsed.AI_ENABLED,
    monthlyBudgetMicroEur: parsed.AI_MONTHLY_BUDGET_MICRO_EUR,
    budgetWarningRatio: parsed.AI_BUDGET_WARNING_RATIO,
  };
}

/**
 * Computes the warning threshold in exact integer micro-euros.
 */
export function computeWarningThresholdMicroEur(
  budgetMicroEur: number,
  warningRatio: number,
): number {
  if (!Number.isSafeInteger(budgetMicroEur) || budgetMicroEur < 0) {
    throw new RangeError("budgetMicroEur must be a non-negative safe integer");
  }
  if (
    !Number.isFinite(warningRatio) ||
    warningRatio <= 0 ||
    warningRatio > 1
  ) {
    throw new RangeError("warningRatio must be in (0, 1]");
  }
  if (budgetMicroEur === 0) return 0;
  const scaledRatio = BigInt(Math.round(warningRatio * RATIO_SCALE));
  const threshold = (BigInt(budgetMicroEur) * scaledRatio) / BigInt(RATIO_SCALE);
  return Number(threshold);
}

/**
 * Formats an exact integer micro-euro amount as a decimal euro string using
 * BigInt integer arithmetic (never floating-point division).
 */
export function formatMicroEurToEur(
  microEur: number,
  options?: { decimalSeparator?: "," | "."; minFractionDigits?: number },
): string {
  if (!Number.isSafeInteger(microEur) || microEur < 0) {
    throw new RangeError("microEur must be a non-negative safe integer");
  }
  const decimalSeparator = options?.decimalSeparator ?? ",";
  const minFractionDigits = Math.min(
    6,
    Math.max(0, options?.minFractionDigits ?? 2),
  );
  const amount = BigInt(microEur);
  const whole = amount / MICRO_EUR_PER_EUR;
  const fracRaw = (amount % MICRO_EUR_PER_EUR).toString().padStart(6, "0");
  let end = fracRaw.length;
  while (end > minFractionDigits && fracRaw[end - 1] === "0") {
    end -= 1;
  }
  const frac = fracRaw.slice(0, end);
  return frac.length > 0
    ? `${whole.toString()}${decimalSeparator}${frac}`
    : whole.toString();
}
