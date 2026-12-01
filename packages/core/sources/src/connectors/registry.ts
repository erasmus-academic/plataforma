import { type Db, getDb } from "@ea/db";
import type { FileStore } from "@ea/files";
import { eq } from "drizzle-orm";
import { EXTRACTOR_ENGINE_VERSION } from "../extraction/extractor.ts";
import {
  type ExtractionRecord,
  extractCapture,
  type FragmentRecord,
  getLatestExtractionForCapture,
  listFragmentsForExtraction,
} from "../extraction/service.ts";
import type { FetchSourceResult } from "../fetcher.ts";
import {
  CaptureNotFoundError,
  type CaptureReviewRecord,
  getLatestCaptureReview,
  getSourceById,
  SourceNotFoundError,
} from "../repository.ts";
import { capture, source } from "../schema.ts";
import type {
  ConnectorFetchOptions,
  OriginConnectorId,
  SourceConnector,
} from "./types.ts";
import { UAM_CONNECTOR_ID, uamConnector } from "./uam.ts";
import { URJC_CONNECTOR_ID, urjcConnector } from "./urjc.ts";

export class UnknownConnectorError extends Error {
  override name = "UnknownConnectorError";
  readonly connectorId: string;

  constructor(connectorId: string) {
    super(`unknown source connector "${connectorId}"`);
    this.connectorId = connectorId;
  }
}

/**
 * Typed registry of approved source connectors, binding each connector id to
 * its AR-13 normalizer, deterministic extraction/PII profile and polite fetch
 * strategy.
 */
export const SOURCE_CONNECTORS: Readonly<
  Record<OriginConnectorId, SourceConnector>
> = Object.freeze({
  [URJC_CONNECTOR_ID]: urjcConnector,
  [UAM_CONNECTOR_ID]: uamConnector,
});

export function isRegisteredConnectorId(
  connectorId: string,
): connectorId is OriginConnectorId {
  return Object.hasOwn(SOURCE_CONNECTORS, connectorId);
}

export function getSourceConnector(
  connectorId: string,
): SourceConnector | null {
  if (!isRegisteredConnectorId(connectorId)) return null;
  return SOURCE_CONNECTORS[connectorId];
}

export function requireSourceConnector(connectorId: string): SourceConnector {
  const connector = getSourceConnector(connectorId);
  if (!connector) throw new UnknownConnectorError(connectorId);
  return connector;
}

export function listSourceConnectors(): readonly SourceConnector[] {
  return Object.values(SOURCE_CONNECTORS);
}

/**
 * Runs a polite capture for a registered source using its declared connector
 * (normalizer, rate limit floor and HTTP strategy). Fails closed when the
 * source does not exist or references an unregistered connector.
 */
export async function fetchRegisteredSourceWithConnector(
  sourceId: string,
  options: ConnectorFetchOptions = {},
): Promise<FetchSourceResult> {
  const db = options.db ?? getDb();
  const src = await getSourceById(sourceId, db);
  if (!src) throw new SourceNotFoundError();
  const connector = requireSourceConnector(src.connector);
  return connector.fetch(src, { ...options, db });
}

export type ExtractCaptureWithConnectorOptions = {
  db?: Db;
  files?: FileStore;
};

export type ExtractCaptureWithConnectorResult = {
  extraction: ExtractionRecord;
  fragments: FragmentRecord[];
  review: CaptureReviewRecord | null;
  reused: boolean;
  connectorId: OriginConnectorId;
};

/**
 * Extracts a downloaded capture using the extraction/PII profile of its
 * source's registered connector. Idempotent for repeated job executions under
 * the same extractor + profile version.
 */
export async function extractCaptureWithConnector(
  captureId: string,
  options: ExtractCaptureWithConnectorOptions = {},
): Promise<ExtractCaptureWithConnectorResult> {
  const db = options.db ?? getDb();
  const [row] = await db
    .select({
      captureId: capture.id,
      connector: source.connector,
    })
    .from(capture)
    .innerJoin(source, eq(capture.sourceId, source.id))
    .where(eq(capture.id, captureId))
    .limit(1);

  if (!row) throw new CaptureNotFoundError();
  const connector = requireSourceConnector(row.connector);
  const profile = connector.extractionProfile;
  const expectedVersion = `${EXTRACTOR_ENGINE_VERSION}+${profile.profileId}@${profile.version}`;

  const existing = await getLatestExtractionForCapture(captureId, db);
  if (
    existing &&
    existing.extractorVersion === expectedVersion &&
    existing.profileId === profile.profileId
  ) {
    const [fragments, review] = await Promise.all([
      listFragmentsForExtraction(existing.id, db),
      getLatestCaptureReview(captureId, db),
    ]);
    return {
      extraction: existing,
      fragments,
      review,
      reused: true,
      connectorId: connector.id,
    };
  }

  const result = await extractCapture(
    {
      captureId,
      profile,
      files: options.files,
    },
    db,
  );
  return {
    extraction: result.extraction,
    fragments: result.fragments,
    review: result.review,
    reused: false,
    connectorId: connector.id,
  };
}
