import { describe, expect, it } from "vitest";
import { z } from "zod";
import { FakeAiAdapter } from "./fake-adapter.ts";
import { AiPiiInputError } from "./pii-guard.ts";
import {
  createAiPort,
  createInMemoryAiPortStore,
  getUtcMonthRange,
} from "./service.ts";

const verdictSchema = z.object({
  status: z.enum(["recomendada", "condicional", "sin_evaluar"]),
  quote: z.string().min(1),
});

function baseStructuredInput() {
  return {
    model: "fake-llm-v1",
    schemaVersion: "analysis-v1",
    systemInstruction: "Compara dos guías docentes citando literalmente.",
    taskInstruction: "Devuelve el estado y la cita literal.",
    documents: [
      {
        kind: "guide" as const,
        label: "Origen 2034030",
        content:
          "Contenidos: pruebas automatizadas y aseguramiento de calidad.",
      },
      {
        kind: "guide" as const,
        label: "Destino INF214",
        content: "Contents: software testing and quality assurance.",
      },
    ],
    outputSchema: verdictSchema,
  };
}

describe("createAiPort", () => {
  it("exposes the live switch independently of the adapter and the store", () => {
    let enabled = true;
    const adapter = new FakeAiAdapter();
    const port = createAiPort({
      adapter,
      getConfig: () => ({
        aiEnabled: enabled,
        monthlyBudgetMicroEur: 1_000_000,
        budgetWarningRatio: 0.8,
      }),
    });
    expect(port.aiEnabled).toBe(true);
    enabled = false;
    expect(port.aiEnabled).toBe(false);
    expect(adapter.callCount).toBe(0);
  });
  it("returns ai_disabled without throwing or calling the adapter when AI_ENABLED=false", async () => {
    const adapter = new FakeAiAdapter({
      structuredCostMicroEur: 100_000,
      onGenerateStructured: () => ({
        status: "sin_evaluar",
        quote: "pruebas automatizadas",
      }),
    });
    const store = createInMemoryAiPortStore();
    const port = createAiPort({
      adapter,
      store,
      config: {
        aiEnabled: false,
        monthlyBudgetMicroEur: 1_000_000,
        budgetWarningRatio: 0.8,
      },
    });

    const structured = await port.generateStructured(baseStructuredInput());
    expect(structured).toMatchObject({
      ok: false,
      reason: "ai_disabled",
      provider: "fake",
      model: "fake-llm-v1",
    });

    const embedded = await port.embedTexts({
      model: "fake-embed-v1",
      schemaVersion: "emb-v1",
      texts: ["Calidad del software"],
    });
    expect(embedded).toMatchObject({
      ok: false,
      reason: "ai_disabled",
      provider: "fake",
      model: "fake-embed-v1",
    });

    expect(adapter.callCount).toBe(0);
    expect(store.runs).toHaveLength(2);
    expect(store.runs.every((r) => r.status === "disabled")).toBe(true);
    expect(store.runs.every((r) => r.costMicroEur === 0)).toBe(true);
  });

  it("caches structured outputs and embeddings by hash, model, and schema version", async () => {
    const adapter = new FakeAiAdapter({
      structuredCostMicroEur: 20_000,
      embeddingsCostMicroEur: 5_000,
      onGenerateStructured: () => ({
        status: "recomendada",
        quote: "pruebas automatizadas",
      }),
    });
    const store = createInMemoryAiPortStore();
    const port = createAiPort({
      adapter,
      store,
      config: {
        aiEnabled: true,
        monthlyBudgetMicroEur: 1_000_000,
        budgetWarningRatio: 0.8,
      },
    });

    const first = await port.generateStructured(baseStructuredInput());
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("expected success");
    expect(first.cacheHit).toBe(false);
    expect(first.usage.costMicroEur).toBe(20_000);
    expect(first.data).toEqual({
      status: "recomendada",
      quote: "pruebas automatizadas",
    });

    const second = await port.generateStructured(baseStructuredInput());
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error("expected cache hit");
    expect(second.cacheHit).toBe(true);
    expect(second.usage.costMicroEur).toBe(0);
    expect(second.inputHash).toBe(first.inputHash);
    expect(adapter.structuredCalls).toHaveLength(1);

    // Changing schemaVersion must bypass the old cache entry.
    const nextVersion = await port.generateStructured({
      ...baseStructuredInput(),
      schemaVersion: "analysis-v2",
    });
    expect(nextVersion.ok).toBe(true);
    if (!nextVersion.ok) throw new Error("expected success");
    expect(nextVersion.cacheHit).toBe(false);
    expect(adapter.structuredCalls).toHaveLength(2);

    // Embeddings also cache identically.
    const emb1 = await port.embedTexts({
      model: "fake-embed-v1",
      schemaVersion: "emb-v1",
      texts: ["Arquitectura del software"],
    });
    const emb2 = await port.embedTexts({
      model: "fake-embed-v1",
      schemaVersion: "emb-v1",
      texts: ["Arquitectura del software"],
    });
    expect(emb1.ok && emb2.ok).toBe(true);
    if (!emb1.ok || !emb2.ok) throw new Error("expected embeddings");
    expect(emb1.cacheHit).toBe(false);
    expect(emb2.cacheHit).toBe(true);
    expect(emb2.data).toEqual(emb1.data);
    expect(adapter.embedCalls).toHaveLength(1);
  });

  it("raises budgetWarning at threshold, blocks when monthly UTC cap is reached, and resets next month", async () => {
    let clock = new Date("2026-12-15T10:00:00Z");
    const adapter = new FakeAiAdapter({
      structuredCostMicroEur: 500_000,
      onGenerateStructured: () => ({
        status: "condicional",
        quote: "pruebas automatizadas",
      }),
    });
    const store = createInMemoryAiPortStore();
    const port = createAiPort({
      adapter,
      store,
      now: () => clock,
      config: {
        aiEnabled: true,
        monthlyBudgetMicroEur: 1_000_000,
        budgetWarningRatio: 0.8,
      },
    });

    // Call 1: 500_000 / 1_000_000 (50%) -> no warning.
    const call1 = await port.generateStructured({
      ...baseStructuredInput(),
      schemaVersion: "v1",
    });
    expect(call1.ok).toBe(true);
    if (!call1.ok) throw new Error("expected call1 ok");
    expect(call1.budgetWarning).toBe(false);
    expect(call1.spentMicroEur).toBe(500_000);

    // Call 2: 1_000_000 / 1_000_000 (100% >= 80%) -> warning reached.
    const call2 = await port.generateStructured({
      ...baseStructuredInput(),
      schemaVersion: "v2",
    });
    expect(call2.ok).toBe(true);
    if (!call2.ok) throw new Error("expected call2 ok");
    expect(call2.budgetWarning).toBe(true);
    expect(call2.spentMicroEur).toBe(1_000_000);

    // Call 3 (uncached): blocked because monthly spend >= budget.
    const call3 = await port.generateStructured({
      ...baseStructuredInput(),
      schemaVersion: "v3",
    });
    expect(call3).toMatchObject({
      ok: false,
      reason: "budget_exceeded",
      spentMicroEur: 1_000_000,
      budgetMicroEur: 1_000_000,
    });
    expect(adapter.structuredCalls).toHaveLength(2);

    // Advance into next UTC month: budget resets cleanly.
    clock = new Date("2027-01-01T00:00:01Z");
    const call4 = await port.generateStructured({
      ...baseStructuredInput(),
      schemaVersion: "v3",
    });
    expect(call4.ok).toBe(true);
    if (!call4.ok) throw new Error("expected call4 ok in new UTC month");
    expect(call4.spentMicroEur).toBe(500_000);
    expect(call4.budgetWarning).toBe(false);
    expect(adapter.structuredCalls).toHaveLength(3);
  });

  it("blocks uncached calls when monthlyBudgetMicroEur is 0 (fail closed)", async () => {
    const adapter = new FakeAiAdapter({
      structuredCostMicroEur: 0,
      onGenerateStructured: () => ({
        status: "sin_evaluar",
        quote: "pruebas automatizadas",
      }),
    });
    const store = createInMemoryAiPortStore();
    const port = createAiPort({
      adapter,
      store,
      config: {
        aiEnabled: true,
        monthlyBudgetMicroEur: 0,
        budgetWarningRatio: 0.8,
      },
    });

    const result = await port.generateStructured(baseStructuredInput());
    expect(result).toMatchObject({
      ok: false,
      reason: "budget_exceeded",
      spentMicroEur: 0,
      budgetMicroEur: 0,
    });
    expect(adapter.callCount).toBe(0);
  });

  it("fails closed on invalid structured JSON output without polluting cache", async () => {
    const adapter = new FakeAiAdapter({
      structuredCostMicroEur: 10_000,
      onGenerateStructured: () => ({
        // Invalid status ("aprobada" is forbidden!) and missing quote.
        status: "aprobada",
      }),
    });
    const store = createInMemoryAiPortStore();
    const port = createAiPort({
      adapter,
      store,
      config: {
        aiEnabled: true,
        monthlyBudgetMicroEur: 1_000_000,
        budgetWarningRatio: 0.8,
      },
    });

    const result = await port.generateStructured(baseStructuredInput());
    expect(result).toMatchObject({
      ok: false,
      reason: "invalid_output",
    });
    expect(store.cache.size).toBe(0);
    expect(store.runs).toHaveLength(1);
    expect(store.runs[0]?.status).toBe("failed");
    expect(store.runs[0]?.costMicroEur).toBe(10_000);
  });

  it("fails closed when a provider returns non-integer cost metrics or throws", async () => {
    const floatCostAdapter = new FakeAiAdapter({
      onGenerateStructured: () => ({
        status: "sin_evaluar",
        quote: "pruebas",
      }),
      usageOverride: { costMicroEur: 12.5 },
    });
    const store = createInMemoryAiPortStore();
    const port = createAiPort({
      adapter: floatCostAdapter,
      store,
      config: {
        aiEnabled: true,
        monthlyBudgetMicroEur: 1_000_000,
        budgetWarningRatio: 0.8,
      },
    });

    const floatRes = await port.generateStructured(baseStructuredInput());
    expect(floatRes).toMatchObject({ ok: false, reason: "invalid_output" });
    expect(store.cache.size).toBe(0);

    const throwingAdapter = new FakeAiAdapter({
      onGenerateStructured: () => {
        throw new Error("upstream timeout");
      },
    });
    const port2 = createAiPort({
      adapter: throwingAdapter,
      store,
      config: {
        aiEnabled: true,
        monthlyBudgetMicroEur: 1_000_000,
        budgetWarningRatio: 0.8,
      },
    });
    const errRes = await port2.generateStructured(baseStructuredInput());
    expect(errRes).toMatchObject({ ok: false, reason: "provider_error" });
    expect(store.runs.at(-1)?.status).toBe("failed");
  });

  it("rejects PII before invoking the adapter or writing any database record", async () => {
    const adapter = new FakeAiAdapter();
    const store = createInMemoryAiPortStore();
    const port = createAiPort({
      adapter,
      store,
      config: {
        aiEnabled: true,
        monthlyBudgetMicroEur: 1_000_000,
        budgetWarningRatio: 0.8,
      },
    });

    await expect(
      port.generateStructured({
        ...baseStructuredInput(),
        documents: [
          {
            kind: "guide",
            label: "Guía con PII",
            content: "Escribir a estudiante@example.test para dudas.",
          },
        ],
      }),
    ).rejects.toThrow(AiPiiInputError);

    await expect(
      port.generateStructured({
        ...baseStructuredInput(),
        metadata: { userEmail: "no-permitido" },
      }),
    ).rejects.toThrow(AiPiiInputError);

    await expect(
      port.embedTexts({
        model: "fake-embed-v1",
        schemaVersion: "v1",
        texts: ["Teléfono de contacto: +34 600 123 456"],
      }),
    ).rejects.toThrow(AiPiiInputError);

    expect(adapter.callCount).toBe(0);
    expect(store.runs).toHaveLength(0);
    expect(store.cache.size).toBe(0);
  });

  it("computes UTC month ranges across year boundaries", () => {
    const range = getUtcMonthRange(new Date("2026-12-31T23:59:59.999Z"));
    expect(range.monthUtc).toBe("2026-12");
    expect(range.start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(range.end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});
