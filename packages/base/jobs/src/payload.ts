import { createHash } from "node:crypto";

/**
 * A job payload carries identifiers only: never e-mails, names or free text.
 * Handlers load whatever else they need from the owning module.
 */
export type JobPayload = Record<string, string | number | boolean | null>;

// Ids, codes and dotted names: letters, digits and . _ : - only.
const SAFE_VALUE = /^[A-Za-z0-9._:-]{1,128}$/;
const SAFE_KEY = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const MAX_FIELDS = 16;

export class UnsafeJobPayloadError extends Error {
  override name = "UnsafeJobPayloadError";
}

/** Throws if the payload holds anything other than identifier-like values. */
export function assertIdOnlyPayload(
  payload: unknown,
): asserts payload is JobPayload {
  if (
    payload === null ||
    typeof payload !== "object" ||
    Array.isArray(payload)
  ) {
    throw new UnsafeJobPayloadError("payload must be a flat object");
  }
  const entries = Object.entries(payload);
  if (entries.length > MAX_FIELDS) {
    throw new UnsafeJobPayloadError("payload has too many fields");
  }
  for (const [key, value] of entries) {
    // Messages name the field only: values could be personal data.
    if (!SAFE_KEY.test(key)) {
      throw new UnsafeJobPayloadError("payload field name is not allowed");
    }
    if (value === null || typeof value === "boolean") continue;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        throw new UnsafeJobPayloadError(`payload field ${key} is not finite`);
      }
      continue;
    }
    if (typeof value !== "string" || !SAFE_VALUE.test(value)) {
      throw new UnsafeJobPayloadError(
        `payload field ${key} is not an identifier`,
      );
    }
  }
}

/**
 * Stable key for a job: same queue and same payload give the same key,
 * whatever the order of the fields. Used to avoid queuing the same work twice.
 */
export function idempotencyKeyFor(queue: string, payload: JobPayload): string {
  const canonical = JSON.stringify(
    Object.keys(payload)
      .sort()
      .map((key) => [key, payload[key]]),
  );
  return createHash("sha256")
    .update(`${queue}\n${canonical}`)
    .digest("hex")
    .slice(0, 32);
}
