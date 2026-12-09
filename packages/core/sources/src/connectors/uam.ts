import { type HTMLElement, NodeType, parse } from "node-html-parser";
import {
  decodeHtmlBytes,
  parseHtmlDocument,
} from "../extraction/html-parser.ts";
import { sanitizeDocumentPii, scrubPiiText } from "../extraction/pii.ts";
import { normalizeLine } from "../extraction/text.ts";
import type { ConnectorExtractionProfile } from "../extraction/types.ts";
import { type FetchSourceResult, fetchSource } from "../fetcher.ts";
import { type PoliteHttpOptions, politeHttpRequest } from "../http-polite.ts";
import type { ContentNormalizer } from "../normalizer.ts";
import type { SourceRecord } from "../repository.ts";
import type { ConnectorFetchOptions, SourceConnector } from "./types.ts";

export const UAM_CONNECTOR_ID = "uam-sigma-html" as const;
/** FU-02: 1 request every 5 seconds (default polite interval). */
export const UAM_MIN_INTERVAL_SECONDS = 5;
export const UAM_DEFAULT_BASE_URL =
  "https://secretaria-virtual.uam.es/doa/consultaPublica";
export const UAM_LEGAL_NOTICE_URL = "https://www.uam.es/uam/aviso-legal";
export const UAM_NORMALIZER_VERSION = "uam-sigma-html-norm@1.1.0";

const UAM_PII_PARAM_NAME_PATTERN =
  /(?:docent|profesor|coord|email|mail|telef|phone|persona|usuario|teacher|lecturer)/i;

const UAM_LISTING_TEACHER_COLUMN_PATTERN =
  /\b(?:docente(?:s)?|profesor(?:a|ado)?|coordinador(?:\/a|a)?|teacher(?:s)?|lecturer(?:s)?)\b/i;

/**
 * Deterministic extraction and PII removal profile for UAM SIGMA HTML teaching
 * guides (`FU-02`, `DOMINIO.md` §5.1).
 *
 * - Decodes ISO-8859-1 HTML.
 * - Scopes strictly to the Spanish tab, discarding the English machine
 *   translation tab (which can misstate fields such as language of instruction).
 * - Discards section `1.11. Coordinador/a` completely, plus links to
 *   `autoservicio.uam.es/paginas-blancas`, emails and phone numbers.
 * - Extracts exact credits (`6.0` ECTS), code, title, period (`1.5 Semestre`),
 *   language (`1.7 Idioma`), contents (`1.13`) and learning outcomes (`1.12`).
 */
export const uamExtractionProfile: ConnectorExtractionProfile = {
  profileId: UAM_CONNECTOR_ID,
  version: "1.1.0",
  format: "html",
  defaultEncoding: "iso-8859-1",
  rootSelector: [
    "body #pilles",
    "body #accordiones",
    "body #tab-es",
    "body #tabs-es",
    "body #tab_es",
    "body #espanol",
    "body #castellano",
    "body [data-lang='es']",
    "body .tab-es",
    "body .pestana-es",
    "body div[lang='es']",
    "body section[lang='es']",
  ].join(", "),
  excludeSelectors: [
    "#pillen",
    "#accordionen",
    "#tab-en",
    "#tabs-en",
    "#tab_en",
    "#ingles",
    "#english",
    "[data-lang='en']",
    ".tab-en",
    ".pestana-en",
    "div[lang='en']",
    "section[lang='en']",
  ],
  pii: {
    sectionSelectors: ["[data-section='1.11']", ".coordinador", "#coordinador"],
    sectionHeadingPatterns: [
      /^1\.11(?:\.\d+)?\.?\b/i,
      /^1\.11\.?\s*coordinador/i,
      /\bcoordinador(?:\/a|a)?\s+de\s+la\s+asignatura\b/i,
      /^(?:equipo\s+docente|profesorado|docentes)\b/i,
    ],
    tableColumnPatterns: [UAM_LISTING_TEACHER_COLUMN_PATTERN],
    inlineLabelPatterns: [
      /^1\.11(?:\.\d+)?\.?\s*coordinador/i,
      /^coordinador(?:\/a|a)?(?:\s+de\s+la\s+asignatura)?$/i,
      /^(?:docente(?:s)?|profesor(?:a|ado)?)$/i,
    ],
    personalUrlPatterns: [
      /https?:\/\/autoservicio\.uam\.es\/paginas-blancas[^\s"'<>)]*/i,
      /\/paginas-blancas[^\s"'<>)]*/i,
    ],
  },
  fields: {
    code: [
      {
        labelPattern: /^(?:1\.0\.?\s*)?c[oó]digo(?:\s+de\s+la\s+asignatura)?$/i,
      },
      { selector: "[data-field='code'], .codigo-asignatura" },
      {
        selector: "h2",
        valuePattern: /^([A-Za-z0-9]*\d[A-Za-z0-9]*)\s*[-–—]\s+\S/,
      },
      {
        sourceUrlParam: "_codAsignatura",
        valuePattern: /^([A-Za-z0-9_-]{3,20})$/,
      },
    ],
    title: [
      { labelPattern: /^(?:nombre\s+de\s+la\s+)?asignatura$/i },
      { selector: "h1, .titulo-asignatura" },
      {
        selector: "h2",
        valuePattern: /^[A-Za-z0-9]*\d[A-Za-z0-9]*\s*[-–—]\s+(.+)$/,
      },
    ],
    credits: [
      {
        labelPattern:
          /^(?:1\.6\.?\s*)?n[uú]mero\s+de\s+cr[eé]ditos(?:\s+ects)?$/i,
        defaultCreditSystem: "ECTS",
      },
      {
        labelPattern:
          /^(?:1\.6\.?\s*)?n\.?[º°o.]?\s*(?:de\s+)?cr[eé]ditos(?:\s+ects)?$/i,
        defaultCreditSystem: "ECTS",
      },
      {
        labelPattern: /^(?:1\.6\.?\s*)?cr[eé]ditos(?:\s+ects)?$/i,
        defaultCreditSystem: "ECTS",
      },
      {
        sectionHeadingPattern:
          /^1\.6\.?\s*(?:n[uú]mero\s+de\s+|n\.?[º°o.]?\s*(?:de\s+)?)?cr[eé]ditos(?:\s+ects)?$/i,
        defaultCreditSystem: "ECTS",
      },
    ],
    period: [
      {
        labelPattern:
          /^(?:1\.5\.?\s*)?(?:semestre|cuatrimestre|per[ií]odo(?:\s+de\s+impartici[oó]n)?)$/i,
      },
      {
        sectionHeadingPattern:
          /^1\.5\.?\s*(?:semestre|cuatrimestre|per[ií]odo(?:\s+de\s+impartici[oó]n)?)$/i,
      },
    ],
    languages: [
      {
        labelPattern:
          /^(?:1\.7\.?\s*)?idioma(?:s)?(?:\s+de\s+impartici[oó]n)?$/i,
      },
      {
        sectionHeadingPattern:
          /^1\.7\.?\s*idioma(?:s)?(?:\s+de\s+impartici[oó]n)?$/i,
      },
    ],
    learningOutcomes: [
      {
        sectionHeadingPattern:
          /^1\.12(?:\.[123])?\.?\s*(?:competencias|resultados\s+de(?:l)?\s+aprendizaje|objetivos)/i,
      },
      {
        labelPattern:
          /^1\.12(?:\.[123])?\.?\s*(?:competencias|resultados\s+de(?:l)?\s+aprendizaje|objetivos)/i,
      },
    ],
    contents: [
      {
        sectionHeadingPattern:
          /^1\.13(?:\.\d+)?\.?\s*(?:contenidos?|temario|programa)/i,
      },
      {
        labelPattern: /^1\.13(?:\.\d+)?\.?\s*(?:contenidos?|temario|programa)/i,
      },
    ],
  },
  criticalFields: ["code", "title", "credits", "contents"],
};

/**
 * AR-13 content normalizer for UAM SIGMA HTML guides: extracts normalized,
 * PII-free text strictly from the Spanish tab so edits in the machine-translated
 * English tab or coordinator directory do not trigger duplicate captures.
 */
export const uamHtmlNormalizer: ContentNormalizer = {
  version: UAM_NORMALIZER_VERSION,
  normalize: ({ bytes, contentType }) => {
    try {
      const parsed = parseHtmlDocument(
        bytes,
        uamExtractionProfile,
        contentType,
      ).document;
      const { document } = sanitizeDocumentPii(
        parsed,
        uamExtractionProfile.pii,
      );
      const normalized = document.sections
        .map((section) =>
          section.heading
            ? `${section.heading}\n${section.text}`
            : section.text,
        )
        .filter((part) => part.length > 0)
        .join("\n\n");
      return normalized.length > 0 ? normalized : null;
    } catch {
      return null;
    }
  },
};

export type UamDiscoveredGuide = {
  code: string;
  title: string;
  courseYear: string | null;
  credits: string | null;
  period: string | null;
  language: string | null;
  /** Sanitized non-PII hidden form fields required to POST `MostrarPubGuiaDocAs`. */
  formFields: Record<string, string>;
  /** Canonical public URL uniquely identifying this guide source. */
  guideUrl: string;
};

export type UamGuideRequestParams = {
  endpointUrl: string;
  formFields: Record<string, string>;
};

export type DiscoverUamGuidesInput = PoliteHttpOptions & {
  /** Base URL of the SIGMA public consultation app (parametrizable for tests). */
  baseUrl?: string;
  /** Academic year as `YYYY` (e.g. `"2026"`) or `YYYY-YY` (normalized to starting year). */
  academicYear: string;
  /** SIGMA centre code (e.g. `"350"`). Never hardcoded in business logic. */
  centreCode: string;
  /** SIGMA study plan code (e.g. `"771"`). Never hardcoded in business logic. */
  planCode: string;
};

export type DiscoverUamGuidesResult =
  | {
      outcome: "ok";
      listingUrl: string;
      guides: UamDiscoveredGuide[];
      droppedTeacherCells: number;
    }
  | {
      outcome: "robots_disallowed" | "reserved" | "failed";
      listingUrl: string;
      guides: [];
      droppedTeacherCells: 0;
      errorCode: string;
    };

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function normalizeLookupKey(text: string): string {
  return normalizeLine(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Converts `"2026-27"` or `"2026"` into SIGMA's `_anoAcademico` parameter (`"2026"`). */
export function toSigmaAcademicYear(academicYear: string): string {
  const trimmed = academicYear.trim();
  const match = /^(\d{4})(?:-\d{2})?$/.exec(trimmed);
  return match?.[1] ?? trimmed;
}

/** Builds the public SIGMA listing URL (`look[conpub]BuscarPubGuiaDocAs`). */
export function buildUamListingUrl(input: {
  baseUrl?: string;
  academicYear: string;
  centreCode: string;
  planCode: string;
}): string {
  const base = trimTrailingSlash(input.baseUrl ?? UAM_DEFAULT_BASE_URL);
  const params = new URLSearchParams({
    entradaPublica: "true",
    idiomaPais: "es.ES",
    _anoAcademico: toSigmaAcademicYear(input.academicYear),
    _centro: input.centreCode.trim(),
    _planEstudio: input.planCode.trim(),
  });
  return `${base}/look[conpub]BuscarPubGuiaDocAs?${params.toString()}`;
}

function sanitizeFormFields(
  fields: Record<string, string>,
): Record<string, string> {
  const safe: Record<string, string> = {};
  for (const key of Object.keys(fields).sort()) {
    const trimmedKey = key.trim();
    if (!trimmedKey || UAM_PII_PARAM_NAME_PATTERN.test(trimmedKey)) continue;
    const rawValue = fields[key];
    if (rawValue === undefined) continue;
    const cleaned = scrubPiiText(
      normalizeLine(rawValue),
      uamExtractionProfile.pii,
    ).text;
    if (cleaned.length > 0) {
      safe[trimmedKey] = cleaned;
    }
  }
  return safe;
}

/** Builds a canonical, deterministic public URL for a UAM SIGMA guide (`MostrarPubGuiaDocAs`). */
export function buildUamGuideUrl(input: {
  baseUrl?: string;
  formFields: Record<string, string>;
}): string {
  const base = trimTrailingSlash(input.baseUrl ?? UAM_DEFAULT_BASE_URL);
  const safeFields = sanitizeFormFields(input.formFields);
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(safeFields)) {
    params.set(key, value);
  }
  return `${base}/look[conpub]MostrarPubGuiaDocAs?${params.toString()}`;
}

/** Extracts `MostrarPubGuiaDocAs` POST parameters from a canonical UAM guide URL. */
export function parseUamGuideUrl(rawUrl: string): UamGuideRequestParams | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  const rawFields: Record<string, string> = {};
  for (const [key, value] of parsed.searchParams.entries()) {
    rawFields[key] = value;
  }
  const formFields = sanitizeFormFields(rawFields);
  if (!formFields._codAsignatura) return null;

  return {
    endpointUrl: `${parsed.origin}${parsed.pathname}`,
    formFields,
  };
}

function directRowCells(row: HTMLElement): HTMLElement[] {
  return row.childNodes.filter(
    (node): node is HTMLElement =>
      node.nodeType === NodeType.ELEMENT_NODE &&
      ((node as HTMLElement).tagName === "TH" ||
        (node as HTMLElement).tagName === "TD"),
  );
}

function readHiddenInputs(container: HTMLElement): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const input of container.querySelectorAll("input")) {
    const type = (input.getAttribute("type") ?? "text").trim().toLowerCase();
    if (type !== "hidden") continue;
    const name = input.getAttribute("name")?.trim();
    if (!name || UAM_PII_PARAM_NAME_PATTERN.test(name)) continue;
    const value = input.getAttribute("value") ?? "";
    fields[name] = value;
  }
  return fields;
}

const UAM_LIVE_SUFFIXED_HIDDEN_FIELDS = [
  "_numGrupos",
  "_centroDesc",
  "_estudioDesc",
  "_codigoPlan",
  "_codigoCurso",
] as const;

/**
 * Reads SIGMA's per-course hidden inputs (`id="_numGrupos<code>"`, etc.) used by
 * live `lanzarUrl('look[conpub]MostrarPubGuiaDocAs', ...)` shared-form tables.
 */
function readSuffixedHiddenInputs(
  root: HTMLElement,
  code: string,
): Record<string, string> {
  if (!/^[A-Za-z0-9_-]+$/.test(code)) return {};
  const fields: Record<string, string> = {};
  for (const fieldName of UAM_LIVE_SUFFIXED_HIDDEN_FIELDS) {
    const input = root.querySelector(`#${fieldName}${code}`);
    if (!input) continue;
    const value = input.getAttribute("value") ?? "";
    if (value) fields[fieldName] = value;
  }
  return fields;
}

function stripTeacherColumnsFromListing(root: HTMLElement): number {
  let droppedCells = 0;

  for (const table of root.querySelectorAll("table")) {
    const rows = table
      .querySelectorAll("tr")
      .filter((row) => row.closest("table") === table);
    const headerRow = rows.find((row) =>
      directRowCells(row).some((cell) => cell.tagName === "TH"),
    );
    if (!headerRow) continue;

    const teacherColIndexes = new Set<number>();
    const groupColIndexes = new Set<number>();
    directRowCells(headerRow).forEach((cell, idx) => {
      const header = normalizeLine(cell.text);
      if (UAM_LISTING_TEACHER_COLUMN_PATTERN.test(header)) {
        teacherColIndexes.add(idx);
      } else if (/\bgrupos?\b/i.test(header)) {
        groupColIndexes.add(idx);
      }
    });
    if (teacherColIndexes.size === 0 && groupColIndexes.size === 0) continue;

    for (const row of rows) {
      const cells = directRowCells(row);
      const isHeader = row === headerRow;
      cells.forEach((cell, idx) => {
        if (teacherColIndexes.has(idx)) {
          if (!isHeader && normalizeLine(cell.text).length > 0) {
            droppedCells++;
          }
          cell.remove();
        }
      });
      if (!isHeader && groupColIndexes.size > 0) {
        // Live UAM SIGMA nests teacher names inside group sub-tables under
        // "Grupos de la asignatura e Idioma" (even across colspan cells)
        // without a "Docentes" header; strip all nested tables before parsing.
        for (const nestedTable of row.querySelectorAll("table")) {
          for (const nestedRow of nestedTable.querySelectorAll("tr")) {
            if (directRowCells(nestedRow).length >= 3) {
              droppedCells++;
            }
          }
          nestedTable.remove();
        }
      }
    }
  }

  return droppedCells;
}

/**
 * Parses the UAM SIGMA listing HTML (`look[conpub]BuscarPubGuiaDocAs`) after
 * completely removing the teachers/docentes column (`FU-02`, D18) so teacher
 * names are never read or persisted in metadata or form fields.
 */
export function parseUamListingHtml(
  htmlText: string,
  options: {
    baseUrl?: string;
    academicYear?: string;
    planCode?: string;
  } = {},
): { guides: UamDiscoveredGuide[]; droppedTeacherCells: number } {
  const baseUrl = trimTrailingSlash(options.baseUrl ?? UAM_DEFAULT_BASE_URL);
  const root = parse(htmlText, { comment: false });

  // Strip the teachers column from the DOM BEFORE reading any row data (FU-02, D18).
  const droppedTeacherCells = stripTeacherColumnsFromListing(root);

  // Locate a shared top-level `formu_Edi` form if SIGMA uses a single form outside the rows.
  const allForms = root.querySelectorAll("form");
  const sharedForm = allForms.find((form) => {
    const name = (form.getAttribute("name") ?? "").trim().toLowerCase();
    const id = (form.getAttribute("id") ?? "").trim().toLowerCase();
    const action = (form.getAttribute("action") ?? "").toLowerCase();
    const isRowForm = form.closest("tr") !== null;
    return (
      !isRowForm &&
      (name === "formu_edi" ||
        id === "formu_edi" ||
        action.includes("mostrarpubguiadocas"))
    );
  });
  const sharedFormFields = sharedForm ? readHiddenInputs(sharedForm) : {};

  const guides: UamDiscoveredGuide[] = [];
  const seenCodes = new Set<string>();

  for (const table of root.querySelectorAll("table")) {
    const rows = table
      .querySelectorAll("tr")
      .filter((row) => row.closest("table") === table);
    if (rows.length === 0) continue;

    let courseYearCol = -1;
    let codeCol = -1;
    let titleCol = -1;
    let creditsCol = -1;
    let periodCol = -1;
    let languageCol = -1;

    for (const row of rows) {
      const cells = directRowCells(row);
      if (cells.length === 0) continue;

      const isHeaderRow = cells.every((cell) => cell.tagName === "TH");
      if (isHeaderRow) {
        cells.forEach((cell, idx) => {
          const header = normalizeLookupKey(cell.text);
          if (header.includes("curso") && courseYearCol < 0) {
            courseYearCol = idx;
          } else if (
            (header.includes("codigo") || header === "cod") &&
            codeCol < 0
          ) {
            codeCol = idx;
          } else if (
            titleCol < 0 &&
            !header.includes("codigo") &&
            !header.includes("grupo") &&
            (header.includes("asignatura") ||
              header.includes("nombre") ||
              header.includes("denominacion"))
          ) {
            titleCol = idx;
          } else if (
            (header.includes("credito") || header.includes("ects")) &&
            creditsCol < 0
          ) {
            creditsCol = idx;
          } else if (
            (header.includes("semestre") ||
              header.includes("cuatrimestre") ||
              header.includes("periodo")) &&
            periodCol < 0
          ) {
            periodCol = idx;
          } else if (
            (header.includes("idioma") || header.includes("lengua")) &&
            !header.includes("grupo") &&
            languageCol < 0
          ) {
            languageCol = idx;
          }
        });
        continue;
      }

      const rowForm = row.querySelector("form");
      const rowFormFields = rowForm
        ? readHiddenInputs(rowForm)
        : readHiddenInputs(row);

      const cellText = (idx: number): string | null => {
        if (idx < 0) return null;
        const cell = cells[idx];
        if (!cell) return null;
        const cleaned = scrubPiiText(
          normalizeLine(cell.text),
          uamExtractionProfile.pii,
        ).text;
        return cleaned.length > 0 ? cleaned : null;
      };

      const code =
        rowFormFields._codAsignatura?.trim() || cellText(codeCol) || "";
      const title = cellText(titleCol) || "";
      if (!code || !title || seenCodes.has(code)) continue;
      seenCodes.add(code);

      const courseYear = cellText(courseYearCol);
      const credits = cellText(creditsCol);
      const period = cellText(periodCol);
      const language = cellText(languageCol);

      const mergedFields: Record<string, string> = {
        ...sharedFormFields,
        ...readSuffixedHiddenInputs(root, code),
        ...rowFormFields,
        _codAsignatura: code,
      };
      if (!mergedFields._anoAcademico && options.academicYear) {
        mergedFields._anoAcademico = toSigmaAcademicYear(options.academicYear);
      }
      if (!mergedFields._codigoPlan && options.planCode) {
        mergedFields._codigoPlan = options.planCode.trim();
      }
      if (!mergedFields._codigoCurso && courseYear) {
        mergedFields._codigoCurso = courseYear;
      }

      const formFields = sanitizeFormFields(mergedFields);

      guides.push({
        code,
        title,
        courseYear,
        credits,
        period,
        language,
        formFields,
        guideUrl: buildUamGuideUrl({ baseUrl, formFields }),
      });
    }
  }

  return { guides, droppedTeacherCells };
}

/**
 * Discovers public UAM SIGMA guides for a given centre, plan and academic year
 * (`FU-02`, `DOMINIO.md` §5.1) via a single respectful `GET` (ISO-8859-1),
 * discarding the teachers column completely before returning metadata.
 */
export async function discoverUamGuides(
  input: DiscoverUamGuidesInput,
): Promise<DiscoverUamGuidesResult> {
  const baseUrl = trimTrailingSlash(input.baseUrl ?? UAM_DEFAULT_BASE_URL);
  const listingUrl = buildUamListingUrl({
    baseUrl,
    academicYear: input.academicYear,
    centreCode: input.centreCode,
    planCode: input.planCode,
  });

  const minIntervalSeconds = Math.max(
    UAM_MIN_INTERVAL_SECONDS,
    input.minIntervalSeconds ?? UAM_MIN_INTERVAL_SECONDS,
  );

  const response = await politeHttpRequest({
    ...input,
    url: listingUrl,
    method: "GET",
    minIntervalSeconds,
  });

  if (response.outcome !== "ok") {
    return {
      outcome: response.outcome,
      listingUrl,
      guides: [],
      droppedTeacherCells: 0,
      errorCode: response.errorCode,
    };
  }

  const html = decodeHtmlBytes(
    response.bytes,
    response.contentType,
    "iso-8859-1",
  );
  const { guides, droppedTeacherCells } = parseUamListingHtml(html, {
    baseUrl,
    academicYear: input.academicYear,
    planCode: input.planCode,
  });

  return {
    outcome: "ok",
    listingUrl,
    guides,
    droppedTeacherCells,
  };
}

/**
 * Fetches one registered UAM SIGMA HTML guide through the respectful
 * `fetchSource` pipeline via `POST look[conpub]MostrarPubGuiaDocAs`, enforcing
 * the 5-second rate limit floor (`FU-02`) and Spanish-tab AR-13 normalizer.
 */
export async function fetchUamGuide(
  src: SourceRecord,
  options: ConnectorFetchOptions = {},
): Promise<FetchSourceResult> {
  const targetUrl = options.targetUrl ?? src.url;
  const minIntervalSeconds = Math.max(
    UAM_MIN_INTERVAL_SECONDS,
    src.minIntervalSeconds,
    options.minIntervalSeconds ?? 0,
  );

  const parsed = parseUamGuideUrl(targetUrl);
  if (!parsed) {
    return fetchSource({
      ...options,
      sourceId: src.id,
      targetUrl,
      normalizer: uamHtmlNormalizer,
      minIntervalSeconds,
    });
  }

  const requestBody = new URLSearchParams(parsed.formFields).toString();
  return fetchSource({
    ...options,
    sourceId: src.id,
    targetUrl,
    requestUrl: parsed.endpointUrl,
    method: "POST",
    requestBody,
    requestHeaders: {
      "content-type": "application/x-www-form-urlencoded",
    },
    normalizer: uamHtmlNormalizer,
    minIntervalSeconds,
  });
}

export const uamConnector: SourceConnector = {
  id: UAM_CONNECTOR_ID,
  format: "html",
  defaultMinIntervalSeconds: UAM_MIN_INTERVAL_SECONDS,
  defaultBaseUrl: UAM_DEFAULT_BASE_URL,
  legalNoticeUrl: UAM_LEGAL_NOTICE_URL,
  normalizer: uamHtmlNormalizer,
  extractionProfile: uamExtractionProfile,
  fetch: fetchUamGuide,
};
