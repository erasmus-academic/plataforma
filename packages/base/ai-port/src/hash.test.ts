import { describe, expect, it } from "vitest";
import { computeCanonicalInputHash } from "./hash.ts";

describe("computeCanonicalInputHash", () => {
  it("produces a 64-character lowercase SHA-256 hex digest", () => {
    const digest = computeCanonicalInputHash({ a: 1, b: "hello" });
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is invariant to object key ordering and undefined properties", () => {
    const first = computeCanonicalInputHash({
      b: { y: 2, x: 1 },
      a: "value",
      c: undefined,
    });
    const second = computeCanonicalInputHash({
      a: "value",
      b: { x: 1, y: 2 },
    });
    expect(first).toBe(second);
  });

  it("is sensitive to array order and value changes", () => {
    const first = computeCanonicalInputHash({ items: ["a", "b"] });
    const second = computeCanonicalInputHash({ items: ["b", "a"] });
    expect(first).not.toBe(second);
  });

  it("rejects non-finite numbers", () => {
    expect(() => computeCanonicalInputHash({ n: Number.NaN })).toThrow(
      RangeError,
    );
    expect(() => computeCanonicalInputHash({ n: Number.POSITIVE_INFINITY })).toThrow(
      RangeError,
    );
  });
});
