import {
  defaultStackParser,
  LightNodeClient,
  makeNodeTransport,
} from "@sentry/node-core/light";
import { type Component, discardBreadcrumb, sanitizeError } from "./privacy.ts";

const FLUSH_TIMEOUT_MS = 2_000;

export function errorClientOptions(
  dsn: string,
  component: Component,
  makeTransport = makeNodeTransport,
): ConstructorParameters<typeof LightNodeClient>[0] {
  const sanitizedEvents = new WeakSet<object>();
  return {
    dsn,
    transport: (options) => {
      const transport = makeTransport(options);
      return {
        flush: (timeout) => transport.flush(timeout),
        send: (envelope) => {
          const [item] = envelope[1];
          const body = item?.[1];
          // SDK internal events can bypass beforeSend. Only accept the
          // single error item returned by our sanitizer, with no attachments.
          if (
            envelope[1].length !== 1 ||
            item?.[0].type !== "event" ||
            typeof body !== "object" ||
            body === null ||
            !sanitizedEvents.has(body)
          ) {
            return Promise.resolve({});
          }
          return transport.send(envelope);
        },
      };
    },
    stackParser: defaultStackParser,
    integrations: [],
    sendDefaultPii: false,
    sendClientReports: false,
    includeServerName: false,
    enableLogs: false,
    enableMetrics: false,
    profileSessionSampleRate: 0,
    beforeSendTransaction: () => null,
    beforeSend: (event, hint) => {
      const sanitized = sanitizeError(event, hint, component);
      sanitizedEvents.add(sanitized);
      return sanitized;
    },
    beforeBreadcrumb: discardBreadcrumb,
  };
}

export function createClient(dsn: string, component: Component) {
  const client = new LightNodeClient(errorClientOptions(dsn, component));
  // The client is private to the reporter. Nothing is bound to the SDK's
  // global scopes and no automatic error, session or tracing hooks run.
  return {
    capture(error: unknown): void {
      try {
        client.captureException(error);
      } catch {
        // Reporting must not mask the application error.
      }
    },
    async flush(): Promise<void> {
      try {
        await client.flush(FLUSH_TIMEOUT_MS);
      } catch {
        // Telemetry delivery must not change the process exit code.
      }
    },
  };
}
