import type { Component } from "./privacy.ts";

export const moduleInfo = { name: "error-reporting", layer: "base" } as const;

export async function createErrorReporter(
  dsn: string | undefined,
  component: Component,
) {
  const configuredDsn = dsn?.trim();
  if (!configuredDsn || configuredDsn === "disabled") return;
  const { createClient } = await import("./client.ts");
  return createClient(configuredDsn, component);
}
