import { existsSync } from "node:fs";
import type {
  ErrorEvent,
  EventHint,
  Exception,
  StackFrame,
} from "@sentry/node-core/light";

export type Component = "web" | "worker";

const ERROR_TYPES = new Set([
  "AggregateError",
  "EvalError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "TypeError",
  "URIError",
]);
const WEB_BUILD_FILE =
  /(?:^|\/)(\.next\/server\/(?:app|chunks)\/(?:(?:[\w[\]-]+|\[\.\.\.[\w-]+\]|\[\[\.\.\.[\w-]+\]\])\/)*[\w.@[\]-]+\.js)$/;
const WORKER_FILE = /(?:^|\/)(dist\/main\.js|src\/(?:main|handlers)\.ts)$/;

function codeFrame(
  frame: StackFrame,
  component: Component,
): StackFrame | undefined {
  const path = frame.filename?.replaceAll("\\", "/");
  if (!path || (component === "web" && path.split("/").includes(".."))) return;
  const filename =
    component === "web"
      ? path.match(WEB_BUILD_FILE)?.[1]
      : path.match(WORKER_FILE)?.[1];
  // Only keep the relative names of deployed web artifacts or worker code.
  if (!filename || (component === "web" && !existsSync(filename))) return;
  return {
    filename,
    lineno: Number.isSafeInteger(frame.lineno) ? frame.lineno : undefined,
    colno: Number.isSafeInteger(frame.colno) ? frame.colno : undefined,
    in_app: true,
  };
}

function cleanException(exception: Exception, component: Component): Exception {
  const frames = exception.stacktrace?.frames
    ?.map((frame) => codeFrame(frame, component))
    .filter((frame) => frame !== undefined);
  return {
    type:
      exception.type && ERROR_TYPES.has(exception.type)
        ? exception.type
        : "Error",
    value: "[redacted]",
    stacktrace: frames?.length ? { frames } : undefined,
  };
}

// Project onto a closed schema. Free text may contain names, opaque tokens or
// other personal data that pattern matching cannot reliably recognize.
export function sanitizeError(
  event: ErrorEvent,
  hint: EventHint,
  component: Component,
): ErrorEvent {
  delete hint.attachments;
  const exceptions = event.exception?.values;
  return {
    type: undefined,
    event_id: hint.event_id,
    timestamp: Number.isFinite(event.timestamp) ? event.timestamp : undefined,
    platform: "node",
    level: "error",
    tags: { component },
    exception: {
      values: exceptions?.length
        ? exceptions.map((exception) => cleanException(exception, component))
        : [{ type: "Error", value: "[redacted]" }],
    },
  };
}

// A breadcrumb's category, message and data are all free-form.
export function discardBreadcrumb(): null {
  return null;
}
