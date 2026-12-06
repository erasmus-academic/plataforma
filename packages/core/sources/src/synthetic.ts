import { recordAuditEvent } from "@ea/audit";
import { type Db, getDb } from "@ea/db";
import { type FileStore, getFileStore, MAX_FILE_BYTES } from "@ea/files";
import { lockCaptureOriginal } from "./capture-lock.ts";
import {
  type ContentNormalizer,
  computeFingerprints,
  RAW_BYTES_NORMALIZER,
} from "./normalizer.ts";
import { getSourceById, SourceNotFoundError } from "./repository.ts";
import { capture } from "./schema.ts";

/**
 * Hosts under the reserved `.test` top-level domain (RFC 6761) never resolve,
 * so a source registered there can only be synthetic.
 */
export function isSyntheticSourceUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === "test" || host.endsWith(".test");
  } catch {
    return false;
  }
}

export class SyntheticCaptureRefusedError extends Error {
  constructor(
    readonly reason: "production" | "not_synthetic_source" | "too_large",
  ) {
    super(`Synthetic capture refused (${reason})`);
    this.name = "SyntheticCaptureRefusedError";
  }
}

export type RecordSyntheticCaptureInput = {
  sourceId: string;
  bytes: Uint8Array;
  contentType: string;
  files?: FileStore;
  normalizer?: ContentNormalizer;
  /** Defaults to `process.env`; only `NODE_ENV` is read. */
  env?: Record<string, string | undefined>;
};

/**
 * Stores a capture of a synthetic guide without downloading anything, for
 * local demonstrations and development (M6-03b). It follows the same path as
 * a real download (dual fingerprints, the shared `captures/` space, the
 * advisory lock and an audit event), so extraction, review and publication
 * work unchanged afterwards.
 *
 * Refused in production and for any source whose URL is not under `.test`:
 * it can never pass invented content off as a real institution's guide.
 */
export async function recordSyntheticCapture(
  input: RecordSyntheticCaptureInput,
  db: Db = getDb(),
): Promise<{ captureId: string; fileKey: string }> {
  const env = input.env ?? process.env;
  if (env.NODE_ENV === "production")
    throw new SyntheticCaptureRefusedError("production");
  if (input.bytes.byteLength > MAX_FILE_BYTES)
    throw new SyntheticCaptureRefusedError("too_large");

  const src = await getSourceById(input.sourceId, db);
  if (!src) throw new SourceNotFoundError();
  if (!isSyntheticSourceUrl(src.url))
    throw new SyntheticCaptureRefusedError("not_synthetic_source");

  const files = input.files ?? getFileStore();
  const fingerprints = await computeFingerprints(
    { bytes: input.bytes, contentType: input.contentType, url: src.url },
    input.normalizer ?? RAW_BYTES_NORMALIZER,
  );
  const fileKey = `captures/${fingerprints.fileSha256}`;

  return db.transaction(async (tx) => {
    await lockCaptureOriginal(tx, fileKey);
    const storedKey = await files.put(input.bytes, { space: "captures" });
    if (storedKey !== fileKey) throw new Error("stored original key mismatch");
    const [row] = await tx
      .insert(capture)
      .values({
        sourceId: src.id,
        sourceUrl: src.url,
        status: "downloaded",
        httpStatus: null,
        contentType: input.contentType,
        fileSha256: fingerprints.fileSha256,
        fileSizeBytes: input.bytes.byteLength,
        fileKey,
        normalizedTextSha256: fingerprints.normalizedTextSha256,
        normalizerVersion: fingerprints.normalizerVersion,
      })
      .returning();
    if (!row) throw new Error("capture insert returned no row");
    await recordAuditEvent(
      {
        actorUserId: null,
        action: "source.synthetic_capture_created",
        subjectType: "capture",
        subjectId: row.id,
        metadata: { sourceId: src.id, status: "downloaded" },
      },
      tx,
    );
    return { captureId: row.id, fileKey };
  });
}
