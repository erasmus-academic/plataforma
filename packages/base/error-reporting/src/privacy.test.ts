import { existsSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sanitizeError } from "./privacy.ts";

vi.mock("node:fs", () => ({ existsSync: vi.fn() }));
const fileExists = vi.mocked(existsSync);

function webFrames(filename: string) {
  const event = sanitizeError(
    {
      type: undefined,
      exception: {
        values: [{ stacktrace: { frames: [{ filename, lineno: 12 }] } }],
      },
    },
    {},
    "web",
  );
  return event.exception?.values?.[0]?.stacktrace?.frames;
}

describe("web build stack frames", () => {
  afterEach(() => fileExists.mockReset());

  it.each([
    ".next/server/app/api/auth/[...all]/route.js",
    ".next/server/app/help/[[...slug]]/page.js",
    ".next/server/chunks/[root-of-the-server]__@better-auth.js",
  ])("keeps the relative name of an existing build file: %s", (filename) => {
    fileExists.mockReturnValue(true);
    expect(webFrames(`/srv/private/web/${filename}`)).toEqual([
      { filename, lineno: 12, in_app: true },
    ]);
    expect(fileExists).toHaveBeenCalledWith(filename);
  });

  it.each([
    ".next/server/app/../chunks/@better-auth.js",
    ".next/server/chunks/../../private.js",
    "/srv/private/../web/.next/server/app/api/auth/[...all]/route.js",
    ".next\\server\\chunks\\..\\@better-auth.js",
    ".next/static/chunks/@better-auth.js",
    "/srv/private/app/api/auth/[...all]/route.js",
  ])("drops a traversal or a path outside the server build: %s", (filename) => {
    fileExists.mockReturnValue(true);
    expect(webFrames(filename)).toBeUndefined();
    expect(fileExists).not.toHaveBeenCalled();
  });

  it("drops files that are absent from the deployed build", () => {
    fileExists.mockReturnValue(false);
    expect(
      webFrames(".next/server/app/api/auth/[...all]/route.js"),
    ).toBeUndefined();
  });
});
