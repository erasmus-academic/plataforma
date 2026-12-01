import type { createErrorReporter } from "@ea/error-reporting";
import type { Instrumentation } from "next";

let reporter: Awaited<ReturnType<typeof createErrorReporter>>;

export async function register(): Promise<void> {
  const dsn = process.env.SENTRY_DSN;
  if (process.env.NEXT_RUNTIME !== "nodejs" || !dsn?.trim()) return;
  const { createErrorReporter: createReporter } = await import(
    "@ea/error-reporting"
  );
  reporter = await createReporter(dsn, "web");
}

export const onRequestError: Instrumentation.onRequestError = (error) => {
  // Next also supplies the request and router context. Keep both out of capture.
  reporter?.capture(error);
};
