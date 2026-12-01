import type {
  ConnectorExtractionProfile,
  DocumentFormat,
} from "../extraction/types.ts";
import type { FetchSourceInput, FetchSourceResult } from "../fetcher.ts";
import type { ContentNormalizer } from "../normalizer.ts";
import type { SourceRecord } from "../repository.ts";

export type OriginConnectorId = "urjc-guias-pdf" | "uam-sigma-html";

export type ConnectorFetchOptions = Omit<
  FetchSourceInput,
  | "sourceId"
  | "normalizer"
  | "method"
  | "requestUrl"
  | "requestBody"
  | "requestHeaders"
>;

export type SourceConnector = {
  readonly id: OriginConnectorId;
  readonly format: DocumentFormat;
  readonly defaultMinIntervalSeconds: number;
  readonly defaultBaseUrl: string;
  readonly legalNoticeUrl: string;
  readonly normalizer: ContentNormalizer;
  readonly extractionProfile: ConnectorExtractionProfile;
  fetch(
    source: SourceRecord,
    options?: ConnectorFetchOptions,
  ): Promise<FetchSourceResult>;
};
