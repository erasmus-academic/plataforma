import { describe, expect, it } from "vitest";
import {
  buildEditionEmbeddingText,
  computeEditionEmbeddingContentHash,
  normalizeEmbeddingVector,
} from "./embeddings.ts";
import { CatalogError } from "./validation.ts";

describe("catalog edition embeddings helpers (I2-05a)", () => {
  it("builds deterministic, trimmed academic text from title, contents, and learning outcomes", () => {
    const text = buildEditionEmbeddingText({
      title: "  Sistemas Operativos  ",
      contents: "Gestión de procesos, memoria virtual y sistemas de ficheros.",
      learningOutcomes: "  Diseñar planificadores y concurrencia segura. ",
    });
    expect(text).toBe(
      "Sistemas Operativos\n\nGestión de procesos, memoria virtual y sistemas de ficheros.\n\nDiseñar planificadores y concurrencia segura.",
    );

    const titleOnly = buildEditionEmbeddingText({
      title: "Algoritmos",
      contents: "   ",
      learningOutcomes: null,
    });
    expect(titleOnly).toBe("Algoritmos");
  });

  it("produces identical SHA-256 content hashes regardless of Unicode normalization form", () => {
    const nfc = computeEditionEmbeddingContentHash("Programación avanzada");
    const nfd = computeEditionEmbeddingContentHash(
      "Programación avanzada".normalize("NFD"),
    );
    expect(nfc).toMatch(/^[0-9a-f]{64}$/);
    expect(nfc).toBe(nfd);
  });

  it("L2-normalizes valid vectors deterministically and rejects empty, non-finite, or zero vectors", () => {
    expect(normalizeEmbeddingVector([3, 4])).toEqual([0.6, 0.8]);
    expect(normalizeEmbeddingVector([1, 1, 1, 1])).toEqual([
      0.5, 0.5, 0.5, 0.5,
    ]);

    for (const invalid of [
      [],
      [0, 0, 0],
      [1, Number.NaN],
      [Number.POSITIVE_INFINITY, 0],
    ]) {
      expect(() => normalizeEmbeddingVector(invalid)).toThrow(CatalogError);
      try {
        normalizeEmbeddingVector(invalid);
      } catch (error) {
        expect((error as CatalogError).reason).toBe("embedding_invalid");
      }
    }
  });
});
