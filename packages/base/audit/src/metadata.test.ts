import { describe, expect, it } from "vitest";
import { assertSafeMetadata, assertSafeToken } from "./metadata.ts";

describe("assertSafeMetadata", () => {
  it("accepts ids, enum-like strings, numbers, booleans and null", () => {
    expect(() =>
      assertSafeMetadata({
        role: "student",
        scope: "global",
        userId: "0b9c6f6e-4c58-4d8e-9f0e-0d3e2f1a7b11",
        count: 3,
        ok: true,
        validUntil: null,
      }),
    ).not.toThrow();
  });

  it.each([
    ["an email address", { who: "ana@example.test" }],
    ["a lone @", { who: "@" }],
    ["a name with spaces", { who: "Ana Pérez" }],
    ["an empty string", { who: "" }],
    ["a very long string", { who: "a".repeat(101) }],
    ["a nested object", { nested: { a: 1 } }],
    ["an array", { list: ["a"] }],
    ["a non-finite number", { n: Number.NaN }],
    ["an undefined value", { n: undefined }],
    ["an email in the key", { "ana@example.test": true }],
  ])("rejects %s", (_label, metadata) => {
    expect(() => assertSafeMetadata(metadata)).toThrow();
  });

  it("rejects non-objects", () => {
    expect(() => assertSafeMetadata(null)).toThrow();
    expect(() => assertSafeMetadata("x")).toThrow();
    expect(() => assertSafeMetadata([])).toThrow();
  });

  it("does not echo the offending value in the error", () => {
    expect(() => assertSafeMetadata({ who: "ana@example.test" })).toThrow(
      /^(?!.*ana@example).*$/s,
    );
  });
});

describe("assertSafeToken", () => {
  it("accepts dotted actions and rejects emails", () => {
    expect(() => assertSafeToken("action", "membership.granted")).not.toThrow();
    expect(() => assertSafeToken("action", "ana@example.test")).toThrow();
    expect(() => assertSafeToken("action", 42)).toThrow();
  });
});
