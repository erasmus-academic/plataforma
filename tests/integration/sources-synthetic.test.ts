import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeDb } from "@ea/db";
import { localFileStore } from "@ea/files";
import { saveEntry } from "@ea/institutions";
import {
  type ConnectorExtractionProfile,
  extractCapture,
  recordSyntheticCapture,
  registerSource,
  SyntheticCaptureRefusedError,
} from "@ea/sources";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeSql, sql } from "./helpers.ts";

// Synthetic guides for local demonstrations (M6-03b). Nothing here is real.
const profile: ConnectorExtractionProfile = {
  profileId: "synthetic-capture-it",
  version: "1",
  format: "html",
  fields: {
    title: [{ selector: "h1" }],
    contents: [{ selector: "#contents" }],
  },
};
const html = new TextEncoder().encode(
  '<h1>Asignatura ficticia</h1><p id="contents">Contenidos ficticios.</p>',
);

let filesDir: string;
let institutionId: string;

beforeAll(async () => {
  filesDir = await mkdtemp(join(tmpdir(), "ea-synthetic-it-"));
  const saved = await saveEntry(
    "institution",
    null,
    {
      code: `SYN-${randomUUID().slice(0, 8)}`,
      name: "Universidad ficticia de captura sintética",
      country: "ES",
      website: "https://synthetic.example.test",
      sourceUrl: "https://synthetic.example.test",
      sourceQuote: "Institución ficticia para la prueba.",
    },
    "synthetic-capture-team",
  );
  if (!saved.ok) throw new Error(saved.error);
  institutionId = saved.id;
});

afterAll(async () => {
  await rm(filesDir, { recursive: true, force: true });
  await closeDb();
  await closeSql();
});

async function source(url: string) {
  return registerSource({
    institutionId,
    url,
    kind: "html",
    connector: profile.profileId,
  });
}

describe("recordSyntheticCapture (M6-03b)", () => {
  it("stores a downloaded capture that extraction reads like a real one", async () => {
    const files = localFileStore(filesDir);
    const src = await source(
      `https://guides.example.test/${randomUUID()}/course`,
    );
    const { captureId, fileKey } = await recordSyntheticCapture({
      sourceId: src.id,
      bytes: html,
      contentType: "text/html",
      files,
      env: {},
    });
    expect(fileKey).toMatch(/^captures\/[0-9a-f]{64}$/);

    const { rows } = await sql().query(
      "SELECT status, file_key, source_url FROM sources.capture WHERE id = $1",
      [captureId],
    );
    expect(rows[0]).toEqual({
      status: "downloaded",
      file_key: fileKey,
      source_url: src.url,
    });
    const audit = await sql().query(
      "SELECT count(*)::int AS n FROM audit.event WHERE subject_id = $1 AND action = 'source.synthetic_capture_created'",
      [captureId],
    );
    expect(audit.rows[0]?.n).toBe(1);

    const extracted = await extractCapture({ captureId, profile, files });
    expect(
      extracted.fragments.find((f) => f.field === "contents")?.text,
    ).toContain("Contenidos ficticios");
  });

  it("refuses sources outside the reserved .test domain", async () => {
    const src = await source(
      `https://guides.example.org/${randomUUID()}/course`,
    );
    await expect(
      recordSyntheticCapture({
        sourceId: src.id,
        bytes: html,
        contentType: "text/html",
        files: localFileStore(filesDir),
        env: {},
      }),
    ).rejects.toMatchObject({ reason: "not_synthetic_source" });
    const { rows } = await sql().query(
      "SELECT count(*)::int AS n FROM sources.capture WHERE source_id = $1",
      [src.id],
    );
    expect(rows[0]?.n).toBe(0);
  });

  it("refuses to run in production", async () => {
    const src = await source(
      `https://guides.example.test/${randomUUID()}/course`,
    );
    await expect(
      recordSyntheticCapture({
        sourceId: src.id,
        bytes: html,
        contentType: "text/html",
        files: localFileStore(filesDir),
        env: { NODE_ENV: "production" },
      }),
    ).rejects.toBeInstanceOf(SyntheticCaptureRefusedError);
    const { rows } = await sql().query(
      "SELECT count(*)::int AS n FROM sources.capture WHERE source_id = $1",
      [src.id],
    );
    expect(rows[0]?.n).toBe(0);
  });
});
