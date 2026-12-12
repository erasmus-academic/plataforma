import { type Db, type DbTransaction, getDb } from "@ea/db";
import type { FileStore } from "@ea/files";
import { eq } from "drizzle-orm";
import { lockCaptureOriginal } from "../capture-lock.ts";
import { EXTRACTOR_ENGINE_VERSION } from "../extraction/extractor.ts";
import {
  type ExtractionRecord,
  extractCapture,
  type FragmentRecord,
  getLatestExtractionForCapture,
  listFragmentsForExtraction,
} from "../extraction/service.ts";
import { type FetchSourceResult, recoveryJobId } from "../fetcher.ts";
import {
  CaptureNotFoundError,
  type CaptureReviewRecord,
  getLatestCaptureReview,
  getLatestContentCapture,
  getSourceById,
  SourceNotFoundError,
  type SourceRecord,
} from "../repository.ts";
import { capture, source } from "../schema.ts";
import {
  AGH_CONNECTOR_ID,
  aghConnector,
  BERGEN_CONNECTOR_ID,
  BRNO_FIT_CONNECTOR_ID,
  bergenConnector,
  brnoFitConnector,
  JONKOPING_CONNECTOR_ID,
  jonkopingConnector,
  LODZ_CONNECTOR_ID,
  lodzConnector,
  PAZMANY_CONNECTOR_ID,
  POLIMI_CONNECTOR_ID,
  pazmanyConnector,
  polimiConnector,
  TU_DRESDEN_CONNECTOR_ID,
  tuDresdenConnector,
} from "./destinations/index.ts";
import {
  UAM_EPS_OFFER_CONNECTOR_ID,
  uamEpsOfferConnector,
} from "./offers/index.ts";
import type {
  ConnectorFetchOptions,
  ConnectorId,
  OfferConnectorId,
  OfferSourceConnector,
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
 * Typed registry of approved source connectors (origin FU-01..FU-02,
 * destination FU-03..FU-10 and offer FU-11), binding each connector id to its
 * AR-13 normalizer, deterministic extraction/PII profile, host restrictions and
 * polite fetch strategy.
 */
export const SOURCE_CONNECTORS: Readonly<Record<ConnectorId, SourceConnector>> =
  Object.freeze({
    [URJC_CONNECTOR_ID]: urjcConnector,
    [UAM_CONNECTOR_ID]: uamConnector,
    [BRNO_FIT_CONNECTOR_ID]: brnoFitConnector,
    [JONKOPING_CONNECTOR_ID]: jonkopingConnector,
    [BERGEN_CONNECTOR_ID]: bergenConnector,
    [PAZMANY_CONNECTOR_ID]: pazmanyConnector,
    [AGH_CONNECTOR_ID]: aghConnector,
    [TU_DRESDEN_CONNECTOR_ID]: tuDresdenConnector,
    [POLIMI_CONNECTOR_ID]: polimiConnector,
    [LODZ_CONNECTOR_ID]: lodzConnector,
    [UAM_EPS_OFFER_CONNECTOR_ID]: uamEpsOfferConnector,
  });

export const OFFER_CONNECTORS: Readonly<
  Record<OfferConnectorId, OfferSourceConnector>
> = Object.freeze({
  [UAM_EPS_OFFER_CONNECTOR_ID]: uamEpsOfferConnector,
});

export function isOfferConnectorId(
  connectorId: string,
): connectorId is OfferConnectorId {
  return Object.hasOwn(OFFER_CONNECTORS, connectorId);
}

export function getOfferConnector(
  connectorId: string,
): OfferSourceConnector | null {
  if (!isOfferConnectorId(connectorId)) return null;
  return OFFER_CONNECTORS[connectorId];
}

export function isRegisteredConnectorId(
  connectorId: string,
): connectorId is ConnectorId {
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

type OriginGuideRecoveryOptions = ConnectorFetchOptions & {
  /** Revalidate and extract this capture under the recovery locks. */
  extractPendingCaptureId?: string;
};

/**
 * For an operator-selected recovery only. Serialize with source changes and
 * the original's review, purge and extraction. A stale queued job is a no-op.
 */
export async function fetchOriginGuideIfPending(
  sourceId: string,
  jobId: string,
  inspect: (
    src: SourceRecord,
    tx: DbTransaction,
  ) => Promise<"fetch" | { resumeCaptureId: string } | false>,
  options: OriginGuideRecoveryOptions = {},
): Promise<
  | FetchSourceResult
  | { outcome: "resume_extraction"; captureId: string; storedNewCapture: false }
  | {
      outcome: "extracted";
      captureId: string;
      storedNewCapture: false;
      result: ExtractCaptureWithConnectorResult;
    }
  | null
> {
  const { extractPendingCaptureId, ...fetchOptions } = options;
  const db = fetchOptions.db ?? getDb();
  return db.transaction(async (tx) => {
    const [src] = await tx
      .select()
      .from(source)
      .where(eq(source.id, sourceId))
      .for("update");
    if (
      !src ||
      (src.connector !== UAM_CONNECTOR_ID &&
        src.connector !== URJC_CONNECTOR_ID)
    )
      return null;
    const previous = await getLatestContentCapture(sourceId, src.url, tx);
    if (previous?.fileKey) await lockCaptureOriginal(tx, previous.fileKey);
    const action = await inspect(src, tx);
    if (!action) return null;
    if (action !== "fetch") {
      if (!previous?.fileKey || previous.id !== action.resumeCaptureId)
        return null;
      if (extractPendingCaptureId !== undefined) {
        if (previous.id !== extractPendingCaptureId) return null;
        // The extraction service's inner transaction is a savepoint on tx.
        // Both outer locks cover the original read and the persisted result.
        const result = await extractCaptureWithConnector(previous.id, {
          db: tx,
          files: fetchOptions.files,
        });
        return {
          outcome: "extracted",
          captureId: previous.id,
          storedNewCapture: false,
          result,
        };
      }
      return {
        outcome: "resume_extraction",
        captureId: previous.id,
        storedNewCapture: false,
      };
    }
    if (extractPendingCaptureId !== undefined) return null;
    return requireSourceConnector(src.connector).fetch(src, {
      ...fetchOptions,
      [recoveryJobId]: jobId,
      db: tx,
      maxAttempts: 1,
      targetUrl: src.url,
    });
  });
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
  connectorId: ConnectorId;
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
      reuseSameVersion: true,
    },
    db,
  );
  return {
    extraction: result.extraction,
    fragments: result.fragments,
    review: result.review,
    reused: result.reused,
    connectorId: connector.id,
  };
}
