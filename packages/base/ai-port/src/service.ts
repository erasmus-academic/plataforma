import { randomUUID } from "node:crypto";
import { type Db, getDb } from "@ea/db";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { computeWarningThresholdMicroEur, readAiPortEnv } from "./env.ts";
import { computeCanonicalInputHash } from "./hash.ts";
import { assertNoPiiInput } from "./pii-guard.ts";
import { buildSafePromptEnvelope } from "./prompt-framing.ts";
import { aiCache, aiRun } from "./schema.ts";
import type {
  AiOperation,
  AiPortConfig,
  AiPortResult,
  AiProviderAdapter,
  AiRunStatus,
  AiUsage,
  EmbedTextsInput,
  GenerateStructuredInput,
} from "./types.ts";

const MAX_PG_INT = 2_147_483_647;

const nonBlankString = z.string().trim().min(1);

const aiUsageSchema = z.object({
  inputTokens: z.number().int().min(0).max(MAX_PG_INT),
  outputTokens: z.number().int().min(0).max(MAX_PG_INT),
  costMicroEur: z.number().int().min(0).max(MAX_PG_INT),
});

const embedTextsInputSchema = z.object({
  model: nonBlankString,
  schemaVersion: nonBlankString,
  texts: z.array(nonBlankString).min(1),
});

function embeddingsOutputSchema(expectedCount: number) {
  return z.array(z.array(z.number().finite()).min(1)).length(expectedCount);
}

export type UtcMonthRange = {
  monthUtc: string;
  start: Date;
  end: Date;
};

/** Computes the half-open UTC calendar month interval `[start, end)`. */
export function getUtcMonthRange(now: Date): UtcMonthRange {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const start = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0, 0));
  const monthUtc = `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}`;
  return { monthUtc, start, end };
}

export type AiCacheLookupKey = {
  operation: AiOperation;
  provider: string;
  model: string;
  schemaVersion: string;
  inputHash: string;
};

export type AiRunInsertRecord = {
  operation: AiOperation;
  provider: string;
  model: string;
  inputHash: string;
  cacheHit: boolean;
  status: AiRunStatus;
  inputTokens: number;
  outputTokens: number;
  costMicroEur: number;
  durationMs: number;
  createdAt: Date;
};

export interface AiPortStore {
  findCache(key: AiCacheLookupKey): Promise<{ responseJson: unknown } | null>;
  saveCache(
    key: AiCacheLookupKey,
    responseJson: unknown,
    createdAt: Date,
  ): Promise<void>;
  insertRun(record: AiRunInsertRecord): Promise<string>;
  getMonthlySpentMicroEur(start: Date, end: Date): Promise<number>;
}

/** Default PostgreSQL-backed store using the least-privilege runtime DB client. */
export function createDrizzleAiPortStore(db: Db): AiPortStore {
  return {
    async findCache(key) {
      const [row] = await db
        .select({ responseJson: aiCache.responseJson })
        .from(aiCache)
        .where(
          and(
            eq(aiCache.operation, key.operation),
            eq(aiCache.provider, key.provider),
            eq(aiCache.model, key.model),
            eq(aiCache.schemaVersion, key.schemaVersion),
            eq(aiCache.inputHash, key.inputHash),
          ),
        )
        .limit(1);
      return row ?? null;
    },

    async saveCache(key, responseJson, createdAt) {
      await db
        .insert(aiCache)
        .values({
          operation: key.operation,
          provider: key.provider,
          model: key.model,
          schemaVersion: key.schemaVersion,
          inputHash: key.inputHash,
          responseJson,
          createdAt,
        })
        .onConflictDoNothing({
          target: [
            aiCache.operation,
            aiCache.provider,
            aiCache.model,
            aiCache.schemaVersion,
            aiCache.inputHash,
          ],
        });
    },

    async insertRun(record) {
      const [inserted] = await db
        .insert(aiRun)
        .values({
          operation: record.operation,
          provider: record.provider,
          model: record.model,
          inputHash: record.inputHash,
          cacheHit: record.cacheHit,
          status: record.status,
          inputTokens: record.inputTokens,
          outputTokens: record.outputTokens,
          costMicroEur: record.costMicroEur,
          durationMs: record.durationMs,
          createdAt: record.createdAt,
        })
        .returning({ id: aiRun.id });
      if (!inserted) {
        throw new Error("ai-port: failed to persist ai_run record");
      }
      return inserted.id;
    },

    async getMonthlySpentMicroEur(start, end) {
      const [row] = await db
        .select({
          spent: sql<string>`COALESCE(SUM(${aiRun.costMicroEur}), 0)::text`,
        })
        .from(aiRun)
        .where(and(gte(aiRun.createdAt, start), lt(aiRun.createdAt, end)));
      const total = Number(row?.spent ?? "0");
      if (!Number.isSafeInteger(total) || total < 0) {
        throw new RangeError(
          "ai-port: monthly spend exceeds safe integer range",
        );
      }
      return total;
    },
  };
}

/** Pure in-memory store for fast deterministic unit tests (not exported publicly). */
export function createInMemoryAiPortStore(): AiPortStore & {
  readonly runs: (AiRunInsertRecord & { id: string })[];
  readonly cache: Map<string, unknown>;
} {
  const runs: (AiRunInsertRecord & { id: string })[] = [];
  const cache = new Map<string, unknown>();

  const cacheKeyOf = (key: AiCacheLookupKey) =>
    [
      key.operation,
      key.provider,
      key.model,
      key.schemaVersion,
      key.inputHash,
    ].join("|");

  return {
    runs,
    cache,
    async findCache(key) {
      const serialized = cacheKeyOf(key);
      if (!cache.has(serialized)) return null;
      return { responseJson: cache.get(serialized) };
    },
    async saveCache(key, responseJson) {
      const serialized = cacheKeyOf(key);
      if (!cache.has(serialized)) {
        cache.set(serialized, structuredClone(responseJson));
      }
    },
    async insertRun(record) {
      const id = randomUUID();
      runs.push({ ...record, id });
      return id;
    },
    async getMonthlySpentMicroEur(start, end) {
      let total = 0;
      for (const run of runs) {
        if (run.createdAt >= start && run.createdAt < end) {
          total += run.costMicroEur;
        }
      }
      return total;
    },
  };
}

export type CreateAiPortOptions = {
  adapter: AiProviderAdapter;
  config?: AiPortConfig;
  getConfig?: () => AiPortConfig;
  db?: Db;
  now?: () => Date;
  /** Internal testing seam; defaults to PostgreSQL via Drizzle. */
  store?: AiPortStore;
};

export type AiPort = {
  readonly provider: string;
  /** Current server switch, including the config supplied to this port. */
  readonly aiEnabled: boolean;
  generateStructured<TSchema extends z.ZodType>(
    input: GenerateStructuredInput<TSchema>,
  ): Promise<AiPortResult<z.infer<TSchema>>>;
  embedTexts(input: EmbedTextsInput): Promise<AiPortResult<number[][]>>;
};

function elapsedMs(startedAt: number): number {
  const diff = Math.max(0, Math.round(performance.now() - startedAt));
  return Math.min(diff, MAX_PG_INT);
}

function sanitizeProviderError(error: unknown): string {
  if (error instanceof Error && error.name) {
    return `Provider invocation failed (${error.name})`;
  }
  return "Provider invocation failed";
}

function zeroUsage(): AiUsage {
  return { inputTokens: 0, outputTokens: 0, costMicroEur: 0 };
}

/**
 * Creates the provider-agnostic AI port with:
 * - strict PII input guard (fail-closed before any call),
 * - anti prompt-injection framing for guides and rules,
 * - kill-switch (`AI_ENABLED=false` returns cleanly without throwing),
 * - SHA-256 response cache (`ai_port.ai_cache`),
 * - exact integer micro-euro monthly UTC budget cap and warning threshold,
 * - Zod validation of structured outputs (fail-closed),
 * - append-only execution ledger (`ai_port.ai_run`).
 */
export function createAiPort(options: CreateAiPortOptions): AiPort {
  const provider = nonBlankString.parse(options.adapter.provider);
  const nowFn = options.now ?? (() => new Date());
  const resolveConfig = (): AiPortConfig =>
    options.config ??
    (options.getConfig ? options.getConfig() : readAiPortEnv());
  const resolveStore = (): AiPortStore =>
    options.store ?? createDrizzleAiPortStore(options.db ?? getDb());

  return {
    provider,
    get aiEnabled() {
      return resolveConfig().aiEnabled;
    },

    async generateStructured<TSchema extends z.ZodType>(
      input: GenerateStructuredInput<TSchema>,
    ): Promise<AiPortResult<z.infer<TSchema>>> {
      const startedAt = performance.now();
      const model = nonBlankString.parse(input.model);
      const schemaVersion = nonBlankString.parse(input.schemaVersion);

      // Strict PII guard runs first, before framing, caching or calling any adapter.
      assertNoPiiInput(
        {
          model,
          schemaVersion,
          systemInstruction: input.systemInstruction,
          taskInstruction: input.taskInstruction,
          documents: input.documents,
          outputSchemaDescription: input.outputSchemaDescription,
          metadata: input.metadata,
        },
        "structured_generation",
      );

      const prompt = buildSafePromptEnvelope({
        systemInstruction: input.systemInstruction,
        taskInstruction: input.taskInstruction,
        documents: input.documents,
        outputSchemaDescription: input.outputSchemaDescription,
      });

      const inputHash = computeCanonicalInputHash({
        operation: "structured_generation",
        schemaVersion,
        model,
        prompt,
        outputSchemaDescription: input.outputSchemaDescription,
        metadata: input.metadata,
      });

      const config = resolveConfig();
      const store = resolveStore();
      const timestamp = nowFn();
      const { start: monthStart, end: monthEnd } = getUtcMonthRange(timestamp);

      if (!config.aiEnabled) {
        const runId = await store.insertRun({
          operation: "structured_generation",
          provider,
          model,
          inputHash,
          cacheHit: false,
          status: "disabled",
          inputTokens: 0,
          outputTokens: 0,
          costMicroEur: 0,
          durationMs: 0,
          createdAt: timestamp,
        });
        return {
          ok: false,
          reason: "ai_disabled",
          runId,
          provider,
          model,
          inputHash,
        };
      }

      const cacheKey: AiCacheLookupKey = {
        operation: "structured_generation",
        provider,
        model,
        schemaVersion,
        inputHash,
      };
      const warningThreshold = computeWarningThresholdMicroEur(
        config.monthlyBudgetMicroEur,
        config.budgetWarningRatio,
      );

      const cached = await store.findCache(cacheKey);
      if (cached !== null) {
        const validated = input.outputSchema.safeParse(cached.responseJson);
        const durationMs = elapsedMs(startedAt);
        if (!validated.success) {
          const runId = await store.insertRun({
            operation: "structured_generation",
            provider,
            model,
            inputHash,
            cacheHit: true,
            status: "failed",
            inputTokens: 0,
            outputTokens: 0,
            costMicroEur: 0,
            durationMs,
            createdAt: timestamp,
          });
          return {
            ok: false,
            reason: "invalid_output",
            runId,
            provider,
            model,
            inputHash,
            errorMessage: "Cached response failed caller schema validation",
            durationMs,
          };
        }

        const spentMicroEur = await store.getMonthlySpentMicroEur(
          monthStart,
          monthEnd,
        );
        const runId = await store.insertRun({
          operation: "structured_generation",
          provider,
          model,
          inputHash,
          cacheHit: true,
          status: "succeeded",
          inputTokens: 0,
          outputTokens: 0,
          costMicroEur: 0,
          durationMs,
          createdAt: timestamp,
        });
        return {
          ok: true,
          data: validated.data,
          runId,
          provider,
          model,
          inputHash,
          cacheHit: true,
          usage: zeroUsage(),
          durationMs,
          budgetWarning:
            config.monthlyBudgetMicroEur > 0 &&
            spentMicroEur >= warningThreshold,
          spentMicroEur,
          budgetMicroEur: config.monthlyBudgetMicroEur,
        };
      }

      const spentMicroEur = await store.getMonthlySpentMicroEur(
        monthStart,
        monthEnd,
      );
      if (
        config.monthlyBudgetMicroEur === 0 ||
        spentMicroEur >= config.monthlyBudgetMicroEur
      ) {
        const runId = await store.insertRun({
          operation: "structured_generation",
          provider,
          model,
          inputHash,
          cacheHit: false,
          status: "budget_exceeded",
          inputTokens: 0,
          outputTokens: 0,
          costMicroEur: 0,
          durationMs: elapsedMs(startedAt),
          createdAt: timestamp,
        });
        return {
          ok: false,
          reason: "budget_exceeded",
          runId,
          provider,
          model,
          inputHash,
          spentMicroEur,
          budgetMicroEur: config.monthlyBudgetMicroEur,
        };
      }

      let rawResponse: Awaited<
        ReturnType<AiProviderAdapter["generateStructured"]>
      >;
      try {
        rawResponse = await options.adapter.generateStructured({
          model,
          schemaVersion,
          prompt,
          outputSchemaDescription: input.outputSchemaDescription,
        });
      } catch (error) {
        const durationMs = elapsedMs(startedAt);
        const runId = await store.insertRun({
          operation: "structured_generation",
          provider,
          model,
          inputHash,
          cacheHit: false,
          status: "failed",
          inputTokens: 0,
          outputTokens: 0,
          costMicroEur: 0,
          durationMs,
          createdAt: timestamp,
        });
        return {
          ok: false,
          reason: "provider_error",
          runId,
          provider,
          model,
          inputHash,
          errorMessage: sanitizeProviderError(error),
          durationMs,
        };
      }

      const durationMs = elapsedMs(startedAt);
      const parsedUsage = aiUsageSchema.safeParse(rawResponse?.usage);
      if (!parsedUsage.success) {
        const runId = await store.insertRun({
          operation: "structured_generation",
          provider,
          model,
          inputHash,
          cacheHit: false,
          status: "failed",
          inputTokens: 0,
          outputTokens: 0,
          costMicroEur: 0,
          durationMs,
          createdAt: timestamp,
        });
        return {
          ok: false,
          reason: "invalid_output",
          runId,
          provider,
          model,
          inputHash,
          errorMessage:
            "Provider returned non-integer or negative usage metrics",
          durationMs,
        };
      }

      const usage = parsedUsage.data;
      const parsedOutput = input.outputSchema.safeParse(rawResponse.rawOutput);
      if (!parsedOutput.success) {
        const runId = await store.insertRun({
          operation: "structured_generation",
          provider,
          model,
          inputHash,
          cacheHit: false,
          status: "failed",
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          costMicroEur: usage.costMicroEur,
          durationMs,
          createdAt: timestamp,
        });
        return {
          ok: false,
          reason: "invalid_output",
          runId,
          provider,
          model,
          inputHash,
          errorMessage: "Provider output failed caller Zod schema validation",
          durationMs,
        };
      }

      await store.saveCache(cacheKey, parsedOutput.data, timestamp);
      const runId = await store.insertRun({
        operation: "structured_generation",
        provider,
        model,
        inputHash,
        cacheHit: false,
        status: "succeeded",
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        costMicroEur: usage.costMicroEur,
        durationMs,
        createdAt: timestamp,
      });

      const totalSpentMicroEur = spentMicroEur + usage.costMicroEur;
      return {
        ok: true,
        data: parsedOutput.data,
        runId,
        provider,
        model,
        inputHash,
        cacheHit: false,
        usage,
        durationMs,
        budgetWarning:
          config.monthlyBudgetMicroEur > 0 &&
          totalSpentMicroEur >= warningThreshold,
        spentMicroEur: totalSpentMicroEur,
        budgetMicroEur: config.monthlyBudgetMicroEur,
      };
    },

    async embedTexts(
      input: EmbedTextsInput,
    ): Promise<AiPortResult<number[][]>> {
      const startedAt = performance.now();
      const parsedInput = embedTextsInputSchema.parse(input);
      const { model, schemaVersion, texts } = parsedInput;

      assertNoPiiInput({ model, schemaVersion, texts }, "embeddings");

      const inputHash = computeCanonicalInputHash({
        operation: "embeddings",
        schemaVersion,
        model,
        texts,
      });

      const config = resolveConfig();
      const store = resolveStore();
      const timestamp = nowFn();
      const { start: monthStart, end: monthEnd } = getUtcMonthRange(timestamp);

      if (!config.aiEnabled) {
        const runId = await store.insertRun({
          operation: "embeddings",
          provider,
          model,
          inputHash,
          cacheHit: false,
          status: "disabled",
          inputTokens: 0,
          outputTokens: 0,
          costMicroEur: 0,
          durationMs: 0,
          createdAt: timestamp,
        });
        return {
          ok: false,
          reason: "ai_disabled",
          runId,
          provider,
          model,
          inputHash,
        };
      }

      const cacheKey: AiCacheLookupKey = {
        operation: "embeddings",
        provider,
        model,
        schemaVersion,
        inputHash,
      };
      const warningThreshold = computeWarningThresholdMicroEur(
        config.monthlyBudgetMicroEur,
        config.budgetWarningRatio,
      );
      const vectorsSchema = embeddingsOutputSchema(texts.length);

      const cached = await store.findCache(cacheKey);
      if (cached !== null) {
        const validated = vectorsSchema.safeParse(cached.responseJson);
        const durationMs = elapsedMs(startedAt);
        if (!validated.success) {
          const runId = await store.insertRun({
            operation: "embeddings",
            provider,
            model,
            inputHash,
            cacheHit: true,
            status: "failed",
            inputTokens: 0,
            outputTokens: 0,
            costMicroEur: 0,
            durationMs,
            createdAt: timestamp,
          });
          return {
            ok: false,
            reason: "invalid_output",
            runId,
            provider,
            model,
            inputHash,
            errorMessage: "Cached embeddings failed schema validation",
            durationMs,
          };
        }

        const spentMicroEur = await store.getMonthlySpentMicroEur(
          monthStart,
          monthEnd,
        );
        const runId = await store.insertRun({
          operation: "embeddings",
          provider,
          model,
          inputHash,
          cacheHit: true,
          status: "succeeded",
          inputTokens: 0,
          outputTokens: 0,
          costMicroEur: 0,
          durationMs,
          createdAt: timestamp,
        });
        return {
          ok: true,
          data: validated.data,
          runId,
          provider,
          model,
          inputHash,
          cacheHit: true,
          usage: zeroUsage(),
          durationMs,
          budgetWarning:
            config.monthlyBudgetMicroEur > 0 &&
            spentMicroEur >= warningThreshold,
          spentMicroEur,
          budgetMicroEur: config.monthlyBudgetMicroEur,
        };
      }

      const spentMicroEur = await store.getMonthlySpentMicroEur(
        monthStart,
        monthEnd,
      );
      if (
        config.monthlyBudgetMicroEur === 0 ||
        spentMicroEur >= config.monthlyBudgetMicroEur
      ) {
        const runId = await store.insertRun({
          operation: "embeddings",
          provider,
          model,
          inputHash,
          cacheHit: false,
          status: "budget_exceeded",
          inputTokens: 0,
          outputTokens: 0,
          costMicroEur: 0,
          durationMs: elapsedMs(startedAt),
          createdAt: timestamp,
        });
        return {
          ok: false,
          reason: "budget_exceeded",
          runId,
          provider,
          model,
          inputHash,
          spentMicroEur,
          budgetMicroEur: config.monthlyBudgetMicroEur,
        };
      }

      let rawResponse: Awaited<ReturnType<AiProviderAdapter["embedTexts"]>>;
      try {
        rawResponse = await options.adapter.embedTexts({
          model,
          schemaVersion,
          texts,
        });
      } catch (error) {
        const durationMs = elapsedMs(startedAt);
        const runId = await store.insertRun({
          operation: "embeddings",
          provider,
          model,
          inputHash,
          cacheHit: false,
          status: "failed",
          inputTokens: 0,
          outputTokens: 0,
          costMicroEur: 0,
          durationMs,
          createdAt: timestamp,
        });
        return {
          ok: false,
          reason: "provider_error",
          runId,
          provider,
          model,
          inputHash,
          errorMessage: sanitizeProviderError(error),
          durationMs,
        };
      }

      const durationMs = elapsedMs(startedAt);
      const parsedUsage = aiUsageSchema.safeParse(rawResponse?.usage);
      if (!parsedUsage.success) {
        const runId = await store.insertRun({
          operation: "embeddings",
          provider,
          model,
          inputHash,
          cacheHit: false,
          status: "failed",
          inputTokens: 0,
          outputTokens: 0,
          costMicroEur: 0,
          durationMs,
          createdAt: timestamp,
        });
        return {
          ok: false,
          reason: "invalid_output",
          runId,
          provider,
          model,
          inputHash,
          errorMessage:
            "Provider returned non-integer or negative usage metrics",
          durationMs,
        };
      }

      const usage = parsedUsage.data;
      const parsedVectors = vectorsSchema.safeParse(rawResponse.vectors);
      if (!parsedVectors.success) {
        const runId = await store.insertRun({
          operation: "embeddings",
          provider,
          model,
          inputHash,
          cacheHit: false,
          status: "failed",
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          costMicroEur: usage.costMicroEur,
          durationMs,
          createdAt: timestamp,
        });
        return {
          ok: false,
          reason: "invalid_output",
          runId,
          provider,
          model,
          inputHash,
          errorMessage: "Provider returned invalid embedding vectors",
          durationMs,
        };
      }

      await store.saveCache(cacheKey, parsedVectors.data, timestamp);
      const runId = await store.insertRun({
        operation: "embeddings",
        provider,
        model,
        inputHash,
        cacheHit: false,
        status: "succeeded",
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        costMicroEur: usage.costMicroEur,
        durationMs,
        createdAt: timestamp,
      });

      const totalSpentMicroEur = spentMicroEur + usage.costMicroEur;
      return {
        ok: true,
        data: parsedVectors.data,
        runId,
        provider,
        model,
        inputHash,
        cacheHit: false,
        usage,
        durationMs,
        budgetWarning:
          config.monthlyBudgetMicroEur > 0 &&
          totalSpentMicroEur >= warningThreshold,
        spentMicroEur: totalSpentMicroEur,
        budgetMicroEur: config.monthlyBudgetMicroEur,
      };
    },
  };
}
