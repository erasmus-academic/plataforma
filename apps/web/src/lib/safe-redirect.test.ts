import { describe, expect, it } from "vitest";
import { DEFAULT_NEXT_PATH, safeNextPath } from "./safe-redirect.ts";

describe("safeNextPath", () => {
  it.each([
    "/estudiante",
    "/equipo",
    "/cuenta/seguridad?motivo=equipo",
    "/a/b?x=1#frag",
    "/",
  ])("keeps the local path %s", (path) => {
    expect(safeNextPath(path)).toBe(path);
  });

  it.each([
    "//evil.example",
    "///evil.example",
    "/\\evil.example",
    "/a\\b",
    "https://evil.example",
    "http://evil.example/estudiante",
    "javascript:alert(1)",
    "data:text/html,x",
    "evil.example",
    "estudiante",
    "\\\\evil.example",
    "\\evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "/\r/evil.example",
    " //evil.example",
    " /estudiante",
    "",
  ])("rejects %j", (value) => {
    expect(safeNextPath(value)).toBe(DEFAULT_NEXT_PATH);
  });

  it.each([undefined, null, 42, ["/equipo"], {}])(
    "rejects a non-string value (%j)",
    (value) => {
      expect(safeNextPath(value)).toBe(DEFAULT_NEXT_PATH);
    },
  );
});
