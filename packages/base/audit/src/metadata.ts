/**
 * Audit metadata can only hold ids, enum-like strings, numbers and booleans.
 * Personal data (emails, names, IPs) must never reach the audit trail.
 */
export type AuditMetadata = Record<string, string | number | boolean | null>;

// Ids and enum-like tokens only. No whitespace and no "@", so an email
// address cannot fit in a value.
const SAFE_TOKEN = /^[A-Za-z0-9_.:-]{1,100}$/;

export function assertSafeToken(label: string, value: unknown): void {
  if (typeof value !== "string" || !SAFE_TOKEN.test(value)) {
    throw new Error(`audit: ${label} must be an id or enum-like token`);
  }
}

/** Runtime guard behind the type. Throws without echoing the offending value. */
export function assertSafeMetadata(
  metadata: unknown,
): asserts metadata is AuditMetadata {
  if (
    typeof metadata !== "object" ||
    metadata === null ||
    Array.isArray(metadata)
  ) {
    throw new Error("audit: metadata must be a flat object");
  }
  for (const [key, value] of Object.entries(metadata)) {
    assertSafeToken(`metadata key`, key);
    if (value === null || typeof value === "boolean") continue;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        throw new Error(`audit: metadata "${key}" must be a finite number`);
      }
      continue;
    }
    if (typeof value === "string") {
      if (!SAFE_TOKEN.test(value)) {
        throw new Error(
          `audit: metadata "${key}" is not an id or enum-like token`,
        );
      }
      continue;
    }
    throw new Error(`audit: metadata "${key}" has an unsupported type`);
  }
}
