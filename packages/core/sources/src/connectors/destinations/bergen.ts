import { parse } from "node-html-parser";
import { decodeHtmlBytes } from "../../extraction/html-parser.ts";
import { scrubPiiText } from "../../extraction/pii.ts";
import { normalizeLine } from "../../extraction/text.ts";
import type { ConnectorExtractionProfile } from "../../extraction/types.ts";
import {
  type PoliteHttpOptions,
  politeHttpRequest,
} from "../../http-polite.ts";
import { createConfigurableConnector } from "../configurable.ts";
import type { SourceConnector } from "../types.ts";

export const BERGEN_CONNECTOR_ID = "bergen-uib-html" as const;
/** FU-05: 1 request every 10 seconds (applying UiB's `Crawl-delay: 10` prudently). */
export const BERGEN_MIN_INTERVAL_SECONDS = 10;
export const BERGEN_DEFAULT_BASE_URL = "https://www.uib.no/en/studies/courses";
export const BERGEN_LEGAL_NOTICE_URL =
  "https://www.uib.no/en/about-uib/privacy-policy-for-the-university-of-bergen";
export const BERGEN_NORMALIZER_VERSION = "bergen-uib-html-norm@1.1.0";

/**
 * Deterministic extraction and PII removal profile for University of Bergen
 * (`www.uib.no/en/studies/courses`) HTML course pages (`FU-05`, `DOMINIO.md` §5.2).
 *
 * - Enforces 10-second rate-limit floor and conditional `ETag`/`Last-Modified`
 *   requests (HTTP `304 Not Modified` handled by `fetchSource`).
 * - Prudently discards `Course Coordinator`, `Course Administrator` and
 *   `Contact information` sections/fields in case a faculty includes personal data.
 */
export const bergenExtractionProfile: ConnectorExtractionProfile = {
  profileId: BERGEN_CONNECTOR_ID,
  version: "1.1.0",
  format: "html",
  defaultEncoding: "utf-8",
  excludeSelectors: ["nav", "header", "footer", ".breadcrumb"],
  pii: {
    sectionSelectors: [
      "#course-coordinator",
      "#contact-information",
      ".course-coordinator",
      ".contact-information",
      "[data-section='course-coordinator']",
      "[data-section='contact-information']",
    ],
    sectionHeadingPatterns: [
      /^course\s+coordinator\b/i,
      /^course\s+administrator\b/i,
      /^contact\s+information\b/i,
    ],
    tableColumnPatterns: [
      /^course\s+coordinator$/i,
      /^contact\s+information$/i,
    ],
    inlineLabelPatterns: [
      /^course\s+coordinator$/i,
      /^course\s+administrator$/i,
      /^contact\s+information$/i,
    ],
    personalUrlPatterns: [/https?:\/\/www\.uib\.no\/en\/persons\/[^\s"'<>)]*/i],
  },
  fields: {
    code: [
      { labelPattern: /^(?:course\s+)?code$/i },
      { selector: "[data-field='code'], .course-code" },
    ],
    title: [
      { labelPattern: /^(?:course\s+)?title$/i },
      { selector: "main h1, article h1, h1" },
    ],
    credits: [
      {
        labelPattern: /^ects\s+credits?$/i,
        defaultCreditSystem: "ECTS",
      },
      {
        sectionHeadingPattern: /^ects\s+credits?\b/i,
        defaultCreditSystem: "ECTS",
      },
      {
        labelPattern: /^credits?$/i,
        defaultCreditSystem: "ECTS",
      },
    ],
    period: [
      {
        labelPattern:
          /^(?:semester\s+of\s+instruction|teaching\s+semesters?|semester)$/i,
      },
      {
        sectionHeadingPattern:
          /^(?:semester\s+of\s+instruction|teaching\s+semesters?)\b/i,
      },
    ],
    languages: [
      {
        labelPattern: /^(?:teaching\s+language|language\s+of\s+instruction)$/i,
      },
      {
        sectionHeadingPattern:
          /^(?:teaching\s+language|language\s+of\s+instruction)\b/i,
      },
    ],
    learningOutcomes: [
      { sectionHeadingPattern: /^learning\s+outcomes?\b/i },
      { labelPattern: /^learning\s+outcomes?$/i },
    ],
    contents: [
      { sectionHeadingPattern: /^objectives\s+and\s+content\b/i },
      { sectionHeadingPattern: /^content\b/i },
      { labelPattern: /^objectives\s+and\s+content$/i },
    ],
  },
  criticalFields: ["code", "title", "credits", "contents"],
};

export const bergenConnector: SourceConnector<typeof BERGEN_CONNECTOR_ID> =
  createConfigurableConnector({
    id: BERGEN_CONNECTOR_ID,
    format: "html",
    defaultMinIntervalSeconds: BERGEN_MIN_INTERVAL_SECONDS,
    defaultBaseUrl: BERGEN_DEFAULT_BASE_URL,
    legalNoticeUrl: BERGEN_LEGAL_NOTICE_URL,
    normalizerVersion: BERGEN_NORMALIZER_VERSION,
    extractionProfile: bergenExtractionProfile,
  });

export type BergenDiscoveredGuide = {
  code: string;
  title: string;
  guideUrl: string;
};

export type DiscoverBergenGuidesInput = PoliteHttpOptions & {
  baseUrl?: string;
  /** UiB subject filter id (e.g. `"2"` for Information and Computer Technology). */
  subjectId: string;
  /** Optional semester version param (`"2026H"` autumn or `"2027V"` spring). */
  startSemester?: string;
  /** Maximum pages to walk (0-indexed; defaults to 20). */
  maxPages?: number;
};

export type DiscoverBergenGuidesResult =
  | {
      outcome: "ok";
      pagesFetched: number;
      guides: BergenDiscoveredGuide[];
    }
  | {
      outcome: "robots_disallowed" | "reserved" | "failed";
      pagesFetched: number;
      guides: [];
      errorCode: string;
    };

/** Builds a paginated UiB listing URL (`/en/studies/courses?subject=<id>&page=<n>`). */
export function buildBergenListingUrl(input: {
  baseUrl?: string;
  subjectId: string;
  page: number;
}): string {
  const base = (input.baseUrl ?? BERGEN_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const params = new URLSearchParams({
    subject: input.subjectId.trim(),
    page: String(Math.max(0, Math.floor(input.page))),
  });
  return `${base}?${params.toString()}`;
}

/** Builds a UiB course URL, optionally pinned to a semester (`start_semester`). */
export function buildBergenCourseUrl(input: {
  baseUrl?: string;
  courseCode: string;
  startSemester?: string;
}): string {
  const base = (input.baseUrl ?? BERGEN_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const slug = encodeURIComponent(input.courseCode.trim().toLowerCase());
  const url = new URL(`${base}/${slug}`);
  if (input.startSemester?.trim()) {
    url.searchParams.set("start_semester", input.startSemester.trim());
  }
  return url.href;
}

/** Parses one UiB paginated course listing HTML page. */
export function parseBergenListingHtml(
  htmlText: string,
  options: { baseUrl?: string; startSemester?: string } = {},
): { guides: BergenDiscoveredGuide[]; hasNextPage: boolean } {
  const baseUrl = options.baseUrl ?? BERGEN_DEFAULT_BASE_URL;
  const origin = new URL(baseUrl).origin;
  const root = parse(htmlText, { comment: false });
  const guides: BergenDiscoveredGuide[] = [];
  const guideByCode = new Map<string, BergenDiscoveredGuide>();

  for (const anchor of root.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href")?.trim();
    if (!href) continue;
    const match = /\/en\/studies\/courses\/([a-z0-9_-]+)(?:[/?#]|$)/i.exec(
      href,
    );
    if (!match?.[1]) continue;

    const code = match[1].toUpperCase();
    const text = scrubPiiText(normalizeLine(anchor.text)).text;
    const title = text.replace(new RegExp(`^${code}\\s*[-–:]?\\s*`, "i"), "");

    const existing = guideByCode.get(code);
    if (existing) {
      if (existing.title === code && title) {
        existing.title = title;
      }
      continue;
    }

    let resolved: URL;
    try {
      resolved = new URL(href, `${origin}/`);
    } catch {
      continue;
    }
    if (options.startSemester?.trim()) {
      resolved.searchParams.set("start_semester", options.startSemester.trim());
    }
    const entry: BergenDiscoveredGuide = {
      code,
      title: title || code,
      guideUrl: resolved.href,
    };
    guideByCode.set(code, entry);
    guides.push(entry);
  }

  const hasNextPage = root
    .querySelectorAll("a[rel='next'], .pager__item--next a, a[href*='page=']")
    .some((a) => {
      const rel = (a.getAttribute("rel") ?? "").toLowerCase();
      const text = normalizeLine(a.text).toLowerCase();
      return rel === "next" || text === "next" || text.includes("next page");
    });

  return { guides, hasNextPage };
}

/** Discovers UiB courses across paginated HTML listings at >= 10s interval (`FU-05`). */
export async function discoverBergenGuides(
  input: DiscoverBergenGuidesInput,
): Promise<DiscoverBergenGuidesResult> {
  const baseUrl = (input.baseUrl ?? BERGEN_DEFAULT_BASE_URL).replace(
    /\/+$/,
    "",
  );
  const minIntervalSeconds = Math.max(
    BERGEN_MIN_INTERVAL_SECONDS,
    input.minIntervalSeconds ?? BERGEN_MIN_INTERVAL_SECONDS,
  );
  const maxPages = Math.max(1, input.maxPages ?? 20);
  const guides: BergenDiscoveredGuide[] = [];
  const seenCodes = new Set<string>();
  let pagesFetched = 0;

  for (let page = 0; page < maxPages; page++) {
    const listingUrl = buildBergenListingUrl({
      baseUrl,
      subjectId: input.subjectId,
      page,
    });
    const response = await politeHttpRequest({
      ...input,
      url: listingUrl,
      method: "GET",
      minIntervalSeconds,
    });

    if (response.outcome !== "ok") {
      if (pagesFetched === 0) {
        return {
          outcome: response.outcome,
          pagesFetched: 0,
          guides: [],
          errorCode: response.errorCode,
        };
      }
      break;
    }

    pagesFetched++;
    const html = decodeHtmlBytes(response.bytes, response.contentType, "utf-8");
    const parsed = parseBergenListingHtml(html, {
      baseUrl,
      startSemester: input.startSemester,
    });

    let addedOnPage = 0;
    for (const guide of parsed.guides) {
      if (seenCodes.has(guide.code)) continue;
      seenCodes.add(guide.code);
      guides.push(guide);
      addedOnPage++;
    }

    if (!parsed.hasNextPage || addedOnPage === 0) break;
  }

  return { outcome: "ok", pagesFetched, guides };
}
