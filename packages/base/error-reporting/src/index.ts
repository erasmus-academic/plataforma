import type { Component } from "./privacy.ts";

export const moduleInfo = { name: "error-reporting", layer: "base" } as const;

// Keep the SDK-compatible syntax here because its parser logs malformed input.
const SENTRY_DSN =
  /^https?:\/\/\w+(?::\w*)?@(?:[\w.-]+|\[[\da-fA-F:.]+\])(?::\d+)?(?:\/[^/?#\\\s]+)*\/\d+$/;

export async function createErrorReporter(
  dsn: string | undefined,
  component: Component,
) {
  const configuredDsn = dsn?.trim();
  if (
    !configuredDsn ||
    !SENTRY_DSN.test(configuredDsn) ||
    !URL.canParse(configuredDsn)
  ) {
    return;
  }
  const { createClient } = await import("./client.ts");
  return createClient(configuredDsn, component);
}
