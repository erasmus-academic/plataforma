import type { ConnectorExtractionProfile } from "../../extraction/types.ts";
import { type FetchSourceResult, fetchSource } from "../../fetcher.ts";
import type { ContentNormalizer } from "../../normalizer.ts";
import type { SourceRecord } from "../../repository.ts";
import type {
  ConnectorFetchOptions,
  OfferSourceConnector,
  ParsedOfferWorkbook,
} from "../types.ts";
import {
  UAM_EPS_OFFER_LANDING_URL,
  UAM_EPS_OFFER_MIN_INTERVAL_SECONDS,
} from "./uam-eps-discovery.ts";
import {
  parseUamEpsOfferWorkbook,
  UAM_EPS_OFFER_COLUMNS,
  UAM_EPS_OFFER_CONNECTOR_ID,
  UAM_EPS_OFFER_SHEETS,
} from "./uam-eps-parser.ts";

export const UAM_EPS_OFFER_LEGAL_NOTICE_URL =
  "https://www.uam.es/uam/aviso-legal";

export const UAM_EPS_OFFER_NORMALIZER_VERSION =
  "uam-eps-offer-xlsx-norm@1.0.0";

/**
 * Deterministic extraction profile for the public UAM EPS offer XLSX (`FU-11`).
 *
 * - Strictly allowlists visible degree sheets (`GII`, `GITT`, `GIB`, `GCID`)
 *   and columns `A:K`.
 * - Never inflates `docProps/core.xml` (`creator`/`lastModifiedBy`),
 *   `customXml/`, `xl/drawings/` or external relationships; stripped metadata
 *   parts are counted in `extraction.piiBreakdown.metadata`.
 * - Emits PII-free row fragments with exact `Sheet!A<n>:K<n>` cell locators.
 */
export const uamEpsOfferExtractionProfile: ConnectorExtractionProfile = {
  profileId: UAM_EPS_OFFER_CONNECTOR_ID,
  version: "1.0.0",
  format: "xlsx",
  xlsx: {
    allowedSheets: [...UAM_EPS_OFFER_SHEETS],
    allowedColumns: [...UAM_EPS_OFFER_COLUMNS],
  },
  fields: {},
  criticalFields: [],
  includeSectionFragments: true,
};

function escapeField(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/**
 * Serializes ONLY normalized, PII-free academic offer rows and footnotes into a
 * canonical text representation for AR-13 fingerprinting.
 *
 * Changes in `docProps/core.xml` (`creator`/`lastModifiedBy`), `customXml/`,
 * drawings, styles, ZIP timestamps or columns outside `A:K` produce the exact
 * same canonical text and therefore never trigger duplicate captures.
 */
export function serializeUamEpsOfferAcademicText(
  workbook: ParsedOfferWorkbook,
): string {
  const lines: string[] = [];

  for (const sheet of workbook.sheets) {
    if (sheet.rows.length === 0 && sheet.footnotes.length === 0) continue;

    lines.push(
      `SHEET|${escapeField(sheet.sheetName)}|YEAR|${escapeField(sheet.academicYear)}`,
    );

    for (const row of sheet.rows) {
      const undergrad =
        row.undergraduateSlots === null ? "" : String(row.undergraduateSlots);
      const master = row.masterSlots === null ? "" : String(row.masterSlots);
      const fullYear =
        row.fullYearOnly === null ? "" : row.fullYearOnly ? "true" : "false";
      const months = row.monthsExact ?? row.monthsRaw ?? "";

      lines.push(
        [
          "ROW",
          escapeField(row.country),
          escapeField(row.erasmusCode),
          escapeField(row.universityName),
          escapeField(row.partnerCentre),
          escapeField(row.iscedArea),
          escapeField(months),
          undergrad,
          master,
          escapeField(row.teachingLanguages.join(",")),
          escapeField(row.languageCertificateRaw),
          fullYear,
          escapeField(row.observations),
        ].join("|"),
      );
    }

    for (const note of sheet.footnotes) {
      lines.push(
        `NOTE|${escapeField(note.marker)}|${escapeField(note.text)}`,
      );
    }
  }

  return lines.join("\n");
}

/**
 * AR-13 content normalizer for the UAM EPS offer XLSX (`FU-11`): hashes only
 * normalized academic rows and scrubbed footnotes so edits to `docProps/core.xml`
 * or auxiliary OOXML parts never trigger new captures.
 */
export const uamEpsOfferNormalizer: ContentNormalizer = {
  version: UAM_EPS_OFFER_NORMALIZER_VERSION,
  normalize: ({ bytes }) => {
    try {
      const parsed = parseUamEpsOfferWorkbook(bytes);
      const canonical = serializeUamEpsOfferAcademicText(parsed);
      return canonical.length > 0 ? canonical : null;
    } catch {
      return null;
    }
  },
};

/**
 * Fetches the public UAM EPS offer XLSX through the respectful `fetchSource`
 * pipeline (`FU-11`), enforcing the 5-second host floor, `Last-Modified` /
 * `If-Modified-Since` HTTP 304 revalidation and AR-13 academic fingerprinting.
 */
export async function fetchUamEpsOffer(
  src: SourceRecord,
  options: ConnectorFetchOptions = {},
): Promise<FetchSourceResult> {
  const targetUrl = options.targetUrl ?? src.url;
  const minIntervalSeconds = Math.max(
    UAM_EPS_OFFER_MIN_INTERVAL_SECONDS,
    src.minIntervalSeconds,
    options.minIntervalSeconds ?? 0,
  );

  return fetchSource({
    ...options,
    sourceId: src.id,
    targetUrl,
    normalizer: uamEpsOfferNormalizer,
    minIntervalSeconds,
  });
}

export const uamEpsOfferConnector: OfferSourceConnector<
  typeof UAM_EPS_OFFER_CONNECTOR_ID
> = Object.freeze({
  id: UAM_EPS_OFFER_CONNECTOR_ID,
  kind: "offer" as const,
  format: "xlsx" as const,
  defaultMinIntervalSeconds: UAM_EPS_OFFER_MIN_INTERVAL_SECONDS,
  defaultBaseUrl: UAM_EPS_OFFER_LANDING_URL,
  legalNoticeUrl: UAM_EPS_OFFER_LEGAL_NOTICE_URL,
  normalizer: uamEpsOfferNormalizer,
  extractionProfile: uamEpsOfferExtractionProfile,
  fetch: fetchUamEpsOffer,
  parseWorkbook: parseUamEpsOfferWorkbook,
});
