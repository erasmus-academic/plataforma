import { describe, expect, it } from "vitest";
import {
  assertIdOnlyPayload,
  idempotencyKeyFor,
  UnsafeJobPayloadError,
} from "./payload.ts";
import { toJobStatus } from "./status.ts";

describe("assertIdOnlyPayload", () => {
  it("accepts identifiers, numbers, booleans and null", () => {
    expect(() =>
      assertIdOnlyPayload({
        captureId: "0d8c1d1e-6c1a-4bd3-9b1e-1f2a3b4c5d6e",
        sourceCode: "urjc.guides",
        attempt: 2,
        force: false,
        parent: null,
      }),
    ).not.toThrow();
  });

  it.each([
    ["an e-mail", { owner: "student@example.test" }],
    ["free text", { note: "hello world" }],
    ["a nested object", { nested: { id: "x" } }],
    ["an array", { ids: ["a", "b"] }],
    ["an empty string", { id: "" }],
    ["a non-finite number", { n: Number.POSITIVE_INFINITY }],
    ["a bad field name", { "bad key": "x" }],
  ])("rejects %s", (_label, payload) => {
    expect(() => assertIdOnlyPayload(payload)).toThrow(UnsafeJobPayloadError);
  });

  it("rejects non-objects", () => {
    expect(() => assertIdOnlyPayload(null)).toThrow(UnsafeJobPayloadError);
    expect(() => assertIdOnlyPayload("id")).toThrow(UnsafeJobPayloadError);
    expect(() => assertIdOnlyPayload([])).toThrow(UnsafeJobPayloadError);
  });

  it("never echoes the rejected value in the error", () => {
    try {
      assertIdOnlyPayload({ owner: "student@example.test" });
    } catch (error) {
      expect((error as Error).message).not.toContain("example.test");
    }
  });
});

describe("idempotencyKeyFor", () => {
  it("ignores field order", () => {
    expect(idempotencyKeyFor("a.b", { x: "1", y: 2 })).toBe(
      idempotencyKeyFor("a.b", { y: 2, x: "1" }),
    );
  });

  it("differs by queue and by value", () => {
    const key = idempotencyKeyFor("a.b", { x: "1" });
    expect(idempotencyKeyFor("a.c", { x: "1" })).not.toBe(key);
    expect(idempotencyKeyFor("a.b", { x: "2" })).not.toBe(key);
  });
});

describe("toJobStatus", () => {
  it("maps the queue states to the documented job states", () => {
    expect(toJobStatus("created")).toBe("queued");
    expect(toJobStatus("active")).toBe("running");
    expect(toJobStatus("completed")).toBe("done");
    expect(toJobStatus("retry")).toBe("retrying");
    expect(toJobStatus("failed")).toBe("failed");
    expect(toJobStatus("cancelled")).toBe("cancelled");
  });
});
