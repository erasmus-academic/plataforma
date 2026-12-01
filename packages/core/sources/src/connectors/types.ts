import type {
  ConnectorExtractionProfile,
  DocumentFormat,
} from "../extraction/types.ts";
import type { FetchSourceInput, FetchSourceResult } from "../fetcher.ts";
import type { ContentNormalizer } from "../normalizer.ts";
import type { SourceRecord } from "../repository.ts";

export type OriginConnectorId = "urjc-guias-pdf" | "uam-sigma-html";

export type DestinationConnectorId =
  | "brno-fit-html"
  | "jonkoping-syllabus-html"
  | "bergen-uib-html"
  | "pazmany-itk-pdf"
  | "agh-sylabus-html"
  | "tu-dresden-pdf"
  | "polimi-scheda-html"
  | "lodz-sylabus-html";

export type ConnectorId = OriginConnectorId | DestinationConnectorId;

export type ConnectorFetchOptions = Omit<
  FetchSourceInput,
  | "sourceId"
  | "normalizer"
  | "method"
  | "requestUrl"
  | "requestBody"
  | "requestHeaders"
>;

export type SourceConnector<TId extends ConnectorId = ConnectorId> = {
  readonly id: TId;
  readonly format: DocumentFormat;
  readonly defaultMinIntervalSeconds: number;
  readonly defaultBaseUrl: string;
  readonly legalNoticeUrl: string;
  readonly blockedHosts?: readonly string[];
  readonly normalizer: ContentNormalizer;
  readonly extractionProfile: ConnectorExtractionProfile;
  fetch(
    source: SourceRecord,
    options?: ConnectorFetchOptions,
  ): Promise<FetchSourceResult>;
};
