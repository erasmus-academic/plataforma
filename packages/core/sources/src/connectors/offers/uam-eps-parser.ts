import { scrubPiiText, sumPiiBreakdown } from "../../extraction/pii.ts";
import { normalizeLine } from "../../extraction/text.ts";
import {
  readXlsxWorkbook,
  type XlsxRow,
  type XlsxSheet,
} from "../../extraction/xlsx-reader.ts";
import type {
  OfferFootnote,
  OfferSheetWarning,
  ParsedOfferRow,
  ParsedOfferSheet,
  ParsedOfferWorkbook,
  ParseOfferWorkbookOptions,
} from "../types.ts";

export const UAM_EPS_OFFER_CONNECTOR_ID = "uam-eps-offer-xlsx" as const;

/** Visible degree sheets documented in `DOMINIO.md` §5.3 (`FU-11`). */
export const UAM_EPS_OFFER_SHEETS: readonly string[] = Object.freeze([
  "GII",
  "GITT",
  "GIB",
  "GCID",
]);

/** Whitelisted columns `A:K` documented in `DOMINIO.md` §5.3 (`FU-11`). */
export const UAM_EPS_OFFER_COLUMNS: readonly string[] = Object.freeze([
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "H",
  "I",
  "J",
  "K",
]);

const MAX_HEADER_SCAN_ROW = 30;

const EXPECTED_HEADER_PATTERNS: Readonly<Record<string, RegExp>> = {
  A: /^c[oó]digo\b/i,
  B: /^universidad\b/i,
  C: /^centro\b/i,
  D: /^(?:[aá]rea\s+)?isced\b/i,
  E: /^meses\b/i,
  F: /^grado\b/i,
  G: /^m[aá]ster\b/i,
  H: /^idioma\b/i,
  I: /^certificado\b/i,
  J: /^(?:solo\s+)?a[nñ]o\s+completo\b|^anual\b/i,
  K: /^observaciones\b/i,
};

const ERASMUS_CODE_PATTERN =
  /^[A-Z]{1,3}[\s-]+[A-Z][A-Z0-9'’-]{1,18}\s*\d{1,3}[A-Z]?$/i;
const COMPACT_ERASMUS_CODE_PATTERN = /^[A-Z]{3,21}\d{2,3}[A-Z]?$/i;

const PLACEHOLDER_PATTERN = /^(?:-|—|–|n\/?a\.?|n\.?\s*d\.?)$/i;

const FULL_YEAR_TRUE_PATTERN =
  /^(?:s[ií]|x|1|yes|true|solo\s+a[nñ]o\s+completo|a[nñ]o\s+completo|anual|full\s*year)$/i;

const FULL_YEAR_FALSE_PATTERN = /^(?:no|0|false)$/i;

const SUPERSCRIPT_DIGIT_MAP: Readonly<Record<string, string>> = {
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
};

function normalizeLookupText(raw: string): string {
  return normalizeLine(raw.replace(/\n+/g, " "))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Normalizes an academic year token (`"2027/28"`, `"2027-28"`, `"2027/2028"`)
 * into canonical `"YYYY-YY"` after verifying consecutive years.
 */
export function normalizeAcademicYear(raw: string): string | null {
  const match = /\b(20\d{2})\s*[/-]\s*(\d{2}|\d{4})\b/.exec(raw);
  if (!match) return null;
  const startYear = Number.parseInt(match[1] as string, 10);
  const rawEnd = match[2] as string;
  const expectedEndYear = startYear + 1;

  if (rawEnd.length === 4) {
    if (Number.parseInt(rawEnd, 10) !== expectedEndYear) return null;
    return `${startYear}-${String(expectedEndYear).slice(-2)}`;
  }

  const endTwo = Number.parseInt(rawEnd, 10);
  if (endTwo !== expectedEndYear % 100) return null;
  return `${startYear}-${String(expectedEndYear).slice(-2)}`;
}

function cleanCellValue(raw: string): { text: string; piiRemoved: number } {
  const collapsed = normalizeLine(raw.replace(/\n+/g, " "));
  if (!collapsed) return { text: "", piiRemoved: 0 };
  const scrubbed = scrubPiiText(collapsed);
  return {
    text: scrubbed.text,
    piiRemoved: sumPiiBreakdown(scrubbed.breakdown),
  };
}

function isHeaderRow(row: XlsxRow): {
  matched: boolean;
  headers: Record<string, string>;
  unexpectedColumns: string[];
} {
  const headers: Record<string, string> = {};
  for (const col of UAM_EPS_OFFER_COLUMNS) {
    const cell = row.cells.get(col);
    if (!cell) continue;
    const cleaned = normalizeLine(cell.value.replace(/\n+/g, " "));
    if (cleaned) headers[col] = cleaned;
  }

  const colA = headers.A ? normalizeLookupText(headers.A) : "";
  const colB = headers.B ? normalizeLookupText(headers.B) : "";
  if (
    !EXPECTED_HEADER_PATTERNS.A?.test(colA) ||
    !EXPECTED_HEADER_PATTERNS.B?.test(colB)
  ) {
    return { matched: false, headers, unexpectedColumns: [] };
  }

  let matchedExtra = 0;
  const unexpectedColumns: string[] = [];
  for (const col of UAM_EPS_OFFER_COLUMNS) {
    if (col === "A" || col === "B") continue;
    const text = headers[col];
    if (!text) continue;
    const pattern = EXPECTED_HEADER_PATTERNS[col];
    if (pattern?.test(normalizeLookupText(text))) {
      matchedExtra++;
    } else {
      unexpectedColumns.push(col);
    }
  }

  return {
    matched: matchedExtra >= 3,
    headers,
    unexpectedColumns,
  };
}

function extractFootnoteRefs(text: string): string[] {
  const refs: string[] = [];
  const seen = new Set<string>();
  const pushRef = (marker: string) => {
    const normalized = marker.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    refs.push(normalized);
  };

  for (const m of text.matchAll(/\(\s*(?:nota\s+)?(\d{1,2}|\*{1,3})\s*\)/gi)) {
    pushRef(m[1] as string);
  }
  for (const m of text.matchAll(/\[\s*(?:nota\s+)?(\d{1,2}|\*{1,3})\s*\]/gi)) {
    pushRef(m[1] as string);
  }
  for (const m of text.matchAll(/(?:^|[^*])(\*{1,3})(?!\*)/g)) {
    pushRef(m[1] as string);
  }
  for (const m of text.matchAll(/[¹²³⁴⁵⁶⁷⁸⁹]/g)) {
    const mapped = SUPERSCRIPT_DIGIT_MAP[m[0]];
    if (mapped) pushRef(mapped);
  }
  // A directive can cite a note in the middle of a sentence. A grade can
  // follow the same verb, including decimal, percentage and scale notation.
  for (const m of text.matchAll(
    /\b(?:ver|v[eé]ase|consultar)\s+nota(?:\s+(\d{1,2})\b(?!\s*(?:[-.,/]\s*\d|%|puntos?\b|(?:de|sobre)\s+\d))|(?=\s*(?:[)\].,;:]|$)))/gi,
  )) {
    pushRef(m[1] ?? "nota");
  }
  if (/^nota$/i.test(text)) pushRef("nota");

  return refs;
}

function parseFootnoteText(
  rawText: string,
  allowUnmarked = true,
): {
  isFootnote: boolean;
  marker: string | null;
  text: string;
} {
  const trimmed = rawText.trim();
  if (!trimmed) return { isFootnote: false, marker: null, text: "" };

  const patterns: readonly [
    RegExp,
    (m: RegExpExecArray) => { marker: string | null; text: string },
  ][] = [
    [
      /^\(\s*(\d{1,2}|[a-zA-Z]|\*{1,3})\s*\)\s*(.+)$/,
      (m) => ({
        marker: (m[1] as string).toLowerCase(),
        text: (m[2] as string).trim(),
      }),
    ],
    [
      /^\[\s*(\d{1,2}|[a-zA-Z]|\*{1,3})\s*\]\s*(.+)$/,
      (m) => ({
        marker: (m[1] as string).toLowerCase(),
        text: (m[2] as string).trim(),
      }),
    ],
    [
      /^(\*{1,3}|†)\s*(.+)$/,
      (m) => ({
        marker: (m[1] as string).toLowerCase(),
        text: (m[2] as string).trim(),
      }),
    ],
    [
      /^([¹²³⁴⁵⁶⁷⁸⁹])\s*(.+)$/,
      (m) => ({
        marker: SUPERSCRIPT_DIGIT_MAP[m[1] as string] ?? null,
        text: (m[2] as string).trim(),
      }),
    ],
    [
      /^(\d{1,2})[.)]\s+(.+)$/,
      (m) => ({
        marker: (m[1] as string).toLowerCase(),
        text: (m[2] as string).trim(),
      }),
    ],
    [
      /^nota(?:\s+(\d{1,2}))?\s*[:.-]\s*(.+)$/i,
      (m) => ({
        marker: m[1] ? m[1].toLowerCase() : "nota",
        text: (m[2] as string).trim(),
      }),
    ],
    [
      /^observaci[oó]n(?:es)?\s*[:.-]\s*(.+)$/i,
      (m) => ({ marker: null, text: (m[1] as string).trim() }),
    ],
  ];

  for (const [pattern, mapper] of patterns) {
    const match = pattern.exec(trimmed);
    if (match) {
      const mapped = mapper(match);
      return { isFootnote: true, marker: mapped.marker, text: mapped.text };
    }
  }

  // Long prose or sentences after offer rows are unmarked sheet notes (e.g. A34).
  if (allowUnmarked && (trimmed.length > 35 || /[.:;!?]/.test(trimmed))) {
    return { isFootnote: true, marker: null, text: trimmed };
  }

  return { isFootnote: false, marker: null, text: trimmed };
}

function isCountrySeparatorText(text: string): boolean {
  if (!text || text.length > 40) return false;
  if (/\d/.test(text)) return false;
  if (ERASMUS_CODE_PATTERN.test(text)) return false;
  return /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ\s/'()-]+$/.test(text);
}

function parseSlotsCell(raw: string | null): {
  value: number | null;
  raw: string | null;
  footnoteRefs: string[];
  ambiguous: boolean;
} {
  if (!raw) {
    return { value: null, raw: null, footnoteRefs: [], ambiguous: false };
  }
  if (PLACEHOLDER_PATTERN.test(raw)) {
    return { value: null, raw, footnoteRefs: [], ambiguous: false };
  }

  const footnoteRefs = extractFootnoteRefs(raw);
  const strippedRefs = raw
    .replace(/\(\s*(?:\d{1,2}|\*{1,3})\s*\)/g, "")
    .replace(/\[\s*(?:\d{1,2}|\*{1,3})\s*\]/g, "")
    .replace(/[*¹²³⁴⁵⁶⁷⁸⁹]+/g, "")
    .trim();

  // Accept exact non-negative integers (including `"0"` and Excel `"0.0"`/`"2.0"`).
  const intMatch = /^(\d+)(?:\.0+)?$/.exec(strippedRefs);
  if (intMatch) {
    const parsed = Number.parseInt(intMatch[1] as string, 10);
    return {
      value: parsed,
      raw,
      footnoteRefs,
      ambiguous: false,
    };
  }

  return { value: null, raw, footnoteRefs, ambiguous: true };
}

function parseMonthsCell(raw: string | null): {
  exact: string | null;
  raw: string | null;
  ambiguous: boolean;
} {
  if (!raw) return { exact: null, raw: null, ambiguous: false };
  if (PLACEHOLDER_PATTERN.test(raw)) {
    return { exact: null, raw, ambiguous: false };
  }

  const normalized = raw.replace(",", ".").trim();
  const decimalMatch = /^(\d+(?:\.\d+)?)$/.exec(normalized);
  if (decimalMatch) {
    const numericStr = (decimalMatch[1] as string).replace(/\.0+$/, "");
    if (Number(numericStr) > 0) {
      return { exact: numericStr, raw, ambiguous: false };
    }
  }

  return { exact: null, raw, ambiguous: true };
}

function parseLanguagesCell(raw: string | null): string[] {
  if (!raw || PLACEHOLDER_PATTERN.test(raw)) return [];
  const parts = raw
    .split(/(?:\/|,|;|\||\by\b|\band\b|\bo\b|\bor\b)/i)
    .map((part) => normalizeLine(part))
    .filter((part) => part.length > 0 && !PLACEHOLDER_PATTERN.test(part));

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(part);
    }
  }
  return unique;
}

function parseFullYearOnlyCell(raw: string | null): {
  value: boolean | null;
  raw: string | null;
  footnoteRefs: string[];
  ambiguous: boolean;
} {
  if (!raw) {
    return { value: null, raw: null, footnoteRefs: [], ambiguous: false };
  }
  if (PLACEHOLDER_PATTERN.test(raw)) {
    return { value: null, raw, footnoteRefs: [], ambiguous: false };
  }

  const footnoteRefs = extractFootnoteRefs(raw);
  const stripped = raw
    .replace(/\(\s*(?:\d{1,2}|\*{1,3})\s*\)/g, "")
    .replace(/\[\s*(?:\d{1,2}|\*{1,3})\s*\]/g, "")
    .replace(/[*¹²³⁴⁵⁶⁷⁸⁹]+/g, "")
    .trim();

  if (FULL_YEAR_TRUE_PATTERN.test(stripped)) {
    return { value: true, raw, footnoteRefs, ambiguous: false };
  }
  if (FULL_YEAR_FALSE_PATTERN.test(stripped)) {
    return { value: false, raw, footnoteRefs, ambiguous: false };
  }

  return { value: null, raw, footnoteRefs, ambiguous: true };
}

function parseSingleSheet(
  sheet: XlsxSheet,
  expectedAcademicYearNormalized: string | null,
): { parsedSheet: ParsedOfferSheet; piiRemoved: number } {
  const warnings: OfferSheetWarning[] = [];
  let piiRemoved = 0;

  let headerRowNumber: number | null = null;
  let headers: Record<string, string> = {};

  for (const row of sheet.rows) {
    if (row.rowNumber > MAX_HEADER_SCAN_ROW) break;
    const check = isHeaderRow(row);
    if (check.matched) {
      headerRowNumber = row.rowNumber;
      headers = check.headers;
      for (const col of check.unexpectedColumns) {
        warnings.push({
          sheet: sheet.name,
          rowNumber: row.rowNumber,
          cell: `${sheet.name}!${col}${row.rowNumber}`,
          code: "unexpected_header",
          message: `Unexpected header label in column ${col}: "${headers[col] ?? ""}"`,
        });
      }
      break;
    }
  }

  // Extract banner and academic year from rows above the header (or top rows if header missing).
  const bannerLimit = headerRowNumber ?? MAX_HEADER_SCAN_ROW;
  const bannerParts: string[] = [];
  let academicYear: string | null = null;
  let academicYearRaw: string | null = null;
  let academicYearLocator: string | null = null;

  for (const row of sheet.rows) {
    if (row.rowNumber >= bannerLimit) break;
    for (const col of UAM_EPS_OFFER_COLUMNS) {
      const cell = row.cells.get(col);
      if (!cell) continue;
      const cleaned = cleanCellValue(cell.value);
      piiRemoved += cleaned.piiRemoved;
      if (!cleaned.text) continue;
      bannerParts.push(cleaned.text);
      if (!academicYear) {
        const year = normalizeAcademicYear(cleaned.text);
        if (year) {
          academicYear = year;
          const rawMatch = /\b20\d{2}\s*[/-]\s*(?:\d{2}|\d{4})\b/.exec(
            cleaned.text,
          );
          academicYearRaw = rawMatch?.[0] ?? cleaned.text;
          academicYearLocator = `${sheet.name}!${cell.ref}`;
        }
      }
    }
  }

  const titleBanner = bannerParts.length > 0 ? bannerParts.join(" | ") : null;

  if (expectedAcademicYearNormalized) {
    if (!academicYear) {
      warnings.push({
        sheet: sheet.name,
        rowNumber: null,
        cell: null,
        code: "academic_year_missing",
        message: `Expected academic year ${expectedAcademicYearNormalized} but none was found in sheet banner`,
      });
    } else if (academicYear !== expectedAcademicYearNormalized) {
      warnings.push({
        sheet: sheet.name,
        rowNumber: null,
        cell: academicYearLocator,
        code: "academic_year_mismatch",
        message: `Expected academic year ${expectedAcademicYearNormalized} but sheet declares ${academicYear}`,
      });
    }
  }

  if (headerRowNumber === null) {
    warnings.push({
      sheet: sheet.name,
      rowNumber: null,
      cell: null,
      code: "missing_header_row",
      message: `Could not detect A:K header row in sheet "${sheet.name}"`,
    });
    return {
      parsedSheet: {
        sheetName: sheet.name,
        titleBanner,
        academicYear,
        academicYearRaw,
        academicYearLocator,
        headerRowNumber: null,
        headers,
        rows: [],
        footnotes: [],
        warnings,
      },
      piiRemoved,
    };
  }

  const rawRows: ParsedOfferRow[] = [];
  const footnotes: OfferFootnote[] = [];
  let currentCountry: string | null = null;

  for (const row of sheet.rows) {
    if (row.rowNumber <= headerRowNumber) continue;

    const cleanedCells = new Map<string, { text: string; ref: string }>();
    for (const col of UAM_EPS_OFFER_COLUMNS) {
      const cell = row.cells.get(col);
      if (!cell) continue;
      const cleaned = cleanCellValue(cell.value);
      piiRemoved += cleaned.piiRemoved;
      if (cleaned.piiRemoved > 0) {
        warnings.push({
          sheet: sheet.name,
          rowNumber: row.rowNumber,
          cell: `${sheet.name}!${cell.ref}`,
          code: "pii_scrubbed_in_cell",
          message: `Scrubbed ${cleaned.piiRemoved} PII pattern(s) from cell ${sheet.name}!${cell.ref}`,
        });
      }
      if (cleaned.text) {
        cleanedCells.set(col, { text: cleaned.text, ref: cell.ref });
      }
    }

    if (cleanedCells.size === 0) continue;

    const colA = cleanedCells.get("A");
    const colB = cleanedCells.get("B");

    // A compact code also needs a numeric duration and a slot count to
    // distinguish it from an arbitrary sheet label ending in digits.
    if (
      colA &&
      colB &&
      (ERASMUS_CODE_PATTERN.test(colA.text) ||
        (COMPACT_ERASMUS_CODE_PATTERN.test(colA.text) &&
          parseMonthsCell(cleanedCells.get("E")?.text ?? null).exact !== null &&
          (parseSlotsCell(cleanedCells.get("F")?.text ?? null).value !== null ||
            parseSlotsCell(cleanedCells.get("G")?.text ?? null).value !==
              null)))
    ) {
      const colC = cleanedCells.get("C") ?? null;
      const colD = cleanedCells.get("D") ?? null;
      const colE = cleanedCells.get("E") ?? null;
      const colF = cleanedCells.get("F") ?? null;
      const colG = cleanedCells.get("G") ?? null;
      const colH = cleanedCells.get("H") ?? null;
      const colI = cleanedCells.get("I") ?? null;
      const colJ = cleanedCells.get("J") ?? null;
      const colK = cleanedCells.get("K") ?? null;

      const months = parseMonthsCell(colE?.text ?? null);
      if (months.ambiguous && colE) {
        warnings.push({
          sheet: sheet.name,
          rowNumber: row.rowNumber,
          cell: `${sheet.name}!${colE.ref}`,
          code: "ambiguous_months_value",
          message: `Non-scalar months value in ${sheet.name}!${colE.ref}: "${colE.text}"`,
        });
      }

      const undergrad = parseSlotsCell(colF?.text ?? null);
      if (undergrad.ambiguous && colF) {
        warnings.push({
          sheet: sheet.name,
          rowNumber: row.rowNumber,
          cell: `${sheet.name}!${colF.ref}`,
          code: "ambiguous_slots_value",
          message: `Ambiguous undergraduate slot value in ${sheet.name}!${colF.ref}: "${colF.text}"`,
        });
      }

      const master = parseSlotsCell(colG?.text ?? null);
      if (master.ambiguous && colG) {
        warnings.push({
          sheet: sheet.name,
          rowNumber: row.rowNumber,
          cell: `${sheet.name}!${colG.ref}`,
          code: "ambiguous_slots_value",
          message: `Ambiguous master slot value in ${sheet.name}!${colG.ref}: "${colG.text}"`,
        });
      }

      const teachingLanguages = parseLanguagesCell(colH?.text ?? null);
      const languageCertRefs = colI ? extractFootnoteRefs(colI.text) : [];
      if (languageCertRefs.length > 0 && colI) {
        warnings.push({
          sheet: sheet.name,
          rowNumber: row.rowNumber,
          cell: `${sheet.name}!${colI.ref}`,
          code: "language_certificate_footnote_ref",
          message: `Language certificate cell ${sheet.name}!${colI.ref} references footnote(s): ${languageCertRefs.join(", ")}`,
        });
      }

      const fullYearOnly = parseFullYearOnlyCell(colJ?.text ?? null);
      if (fullYearOnly.ambiguous && colJ) {
        warnings.push({
          sheet: sheet.name,
          rowNumber: row.rowNumber,
          cell: `${sheet.name}!${colJ.ref}`,
          code: "ambiguous_full_year_only",
          message: `Ambiguous full-year-only flag in ${sheet.name}!${colJ.ref}: "${colJ.text}"`,
        });
      }

      const obsRefs = colK ? extractFootnoteRefs(colK.text) : [];
      const allRowRefs = [
        ...new Set([
          ...languageCertRefs,
          ...undergrad.footnoteRefs,
          ...master.footnoteRefs,
          ...fullYearOnly.footnoteRefs,
          ...obsRefs,
        ]),
      ];

      const fieldLocators: Record<string, string> = {
        erasmusCode: `${sheet.name}!${colA.ref}`,
        universityName: `${sheet.name}!${colB.ref}`,
      };
      if (colC) fieldLocators.partnerCentre = `${sheet.name}!${colC.ref}`;
      if (colD) fieldLocators.iscedArea = `${sheet.name}!${colD.ref}`;
      if (colE) fieldLocators.months = `${sheet.name}!${colE.ref}`;
      if (colF) fieldLocators.undergraduateSlots = `${sheet.name}!${colF.ref}`;
      if (colG) fieldLocators.masterSlots = `${sheet.name}!${colG.ref}`;
      if (colH) fieldLocators.teachingLanguages = `${sheet.name}!${colH.ref}`;
      if (colI) fieldLocators.languageCertificate = `${sheet.name}!${colI.ref}`;
      if (colJ) fieldLocators.fullYearOnly = `${sheet.name}!${colJ.ref}`;
      if (colK) fieldLocators.observations = `${sheet.name}!${colK.ref}`;

      rawRows.push({
        sheetName: sheet.name,
        rowNumber: row.rowNumber,
        locator: {
          sheet: sheet.name,
          rowNumber: row.rowNumber,
          range: `${sheet.name}!A${row.rowNumber}:K${row.rowNumber}`,
        },
        country: currentCountry,
        erasmusCode: colA.text.toUpperCase(),
        universityName: colB.text,
        partnerCentre:
          colC && !PLACEHOLDER_PATTERN.test(colC.text) ? colC.text : null,
        iscedArea:
          colD && !PLACEHOLDER_PATTERN.test(colD.text) ? colD.text : null,
        monthsExact: months.exact,
        monthsRaw: months.raw,
        undergraduateSlots: undergrad.value,
        undergraduateSlotsRaw: undergrad.raw,
        masterSlots: master.value,
        masterSlotsRaw: master.raw,
        teachingLanguages,
        teachingLanguageRaw: colH?.text ?? null,
        languageCertificateRaw: colI?.text ?? null,
        languageCertificateFootnoteRefs: languageCertRefs,
        fullYearOnly: fullYearOnly.value,
        fullYearOnlyRaw: fullYearOnly.raw,
        observations:
          colK && !PLACEHOLDER_PATTERN.test(colK.text) ? colK.text : null,
        footnoteRefs: allRowRefs,
        resolvedFootnotes: [],
        fieldLocators,
      });
      continue;
    }

    // 2. Footnote or country separator row (single text entry without a university in B).
    if (!colB && cleanedCells.size === 1) {
      const onlyCell = [...cleanedCells.values()][0] as {
        text: string;
        ref: string;
      };
      const noteCheck = parseFootnoteText(onlyCell.text);
      if (noteCheck.isFootnote) {
        footnotes.push({
          marker: noteCheck.marker,
          text: noteCheck.text,
          locator: { sheet: sheet.name, cell: `${sheet.name}!${onlyCell.ref}` },
        });
        continue;
      }
      if (colA && isCountrySeparatorText(colA.text)) {
        currentCountry = colA.text;
        continue;
      }
    }

    // 3. Split footnotes require a marker so an unrecognized offer row
    // remains visible as a warning rather than being collected as prose.
    if (colA) {
      const joinedText = [...cleanedCells.values()]
        .map((c) => c.text)
        .join(" ");
      const noteCheck = parseFootnoteText(joinedText, false);
      if (noteCheck.isFootnote) {
        footnotes.push({
          marker: noteCheck.marker,
          text: noteCheck.text,
          locator: { sheet: sheet.name, cell: `${sheet.name}!${colA.ref}` },
        });
        continue;
      }
    }

    warnings.push({
      sheet: sheet.name,
      rowNumber: row.rowNumber,
      cell: `${sheet.name}!A${row.rowNumber}`,
      code: "unrecognized_row",
      message: `Unrecognized non-empty row at ${sheet.name}!A${row.rowNumber}:K${row.rowNumber}`,
    });
  }

  if (rawRows.length === 0) {
    warnings.push({
      sheet: sheet.name,
      rowNumber: null,
      cell: null,
      code: "no_offer_rows",
      message: `No destination offer rows detected in sheet "${sheet.name}"`,
    });
  }

  // Second pass: resolve footnote callouts against parsed sheet footnotes.
  const unmarkedFootnotes = footnotes.filter((fn) => fn.marker === null);
  const resolvedRows: ParsedOfferRow[] = rawRows.map((row) => {
    if (row.footnoteRefs.length === 0) return row;

    const resolved: OfferFootnote[] = [];
    const seenLocators = new Set<string>();

    for (const ref of row.footnoteRefs) {
      const matches = footnotes.filter(
        (fn) => fn.marker !== null && fn.marker.toLowerCase() === ref,
      );
      if (matches.length > 0) {
        for (const fn of matches) {
          if (!seenLocators.has(fn.locator.cell)) {
            seenLocators.add(fn.locator.cell);
            resolved.push(fn);
          }
        }
        continue;
      }

      if (
        (ref === "nota" || ref === "*") &&
        unmarkedFootnotes.length === 1 &&
        unmarkedFootnotes[0]
      ) {
        const fn = unmarkedFootnotes[0];
        if (!seenLocators.has(fn.locator.cell)) {
          seenLocators.add(fn.locator.cell);
          resolved.push(fn);
        }
        continue;
      }

      warnings.push({
        sheet: sheet.name,
        rowNumber: row.rowNumber,
        cell: row.fieldLocators.languageCertificate ?? row.locator.range,
        code: "unresolved_footnote_ref",
        message: `Footnote callout "${ref}" at row ${row.rowNumber} did not match any note on sheet "${sheet.name}"`,
      });
    }

    return {
      ...row,
      resolvedFootnotes: resolved,
    };
  });

  return {
    parsedSheet: {
      sheetName: sheet.name,
      titleBanner,
      academicYear,
      academicYearRaw,
      academicYearLocator,
      headerRowNumber,
      headers,
      rows: resolvedRows,
      footnotes,
      warnings,
    },
    piiRemoved,
  };
}

/**
 * Deterministic parser for the public UAM EPS Erasmus+ offer XLSX (`FU-11`,
 * `DOMINIO.md` §5.3).
 *
 * - Reads only visible whitelisted degree sheets (`GII`, `GITT`, `GIB`, `GCID`)
 *   and whitelisted columns `A:K`.
 * - Never inflates `docProps/core.xml` (`creator`/`lastModifiedBy`),
 *   `customXml/`, `xl/drawings/` or external relationships.
 * - Preserves explicit `0` slot counts distinct from empty (`null` = unknown),
 *   exact months without inferring semester, full-year-only restrictions,
 *   country separators, footnote callouts and cell locators.
 */
export function parseUamEpsOfferWorkbook(
  bytes: Uint8Array,
  options: ParseOfferWorkbookOptions = {},
): ParsedOfferWorkbook {
  const allowedSheets = options.allowedSheets ?? UAM_EPS_OFFER_SHEETS;
  const expectedAcademicYear = options.expectedAcademicYear
    ? (normalizeAcademicYear(options.expectedAcademicYear) ??
      options.expectedAcademicYear.trim())
    : null;

  const workbook = readXlsxWorkbook(bytes, {
    allowedSheets,
    allowedColumns: UAM_EPS_OFFER_COLUMNS,
  });

  const sheets: ParsedOfferSheet[] = [];
  const allWarnings: OfferSheetWarning[] = [];
  const yearsSet = new Set<string>();
  let piiRemovedCount = workbook.strippedPiiMetadataEntries.length;

  for (const sheet of workbook.sheets) {
    const { parsedSheet, piiRemoved } = parseSingleSheet(
      sheet,
      expectedAcademicYear,
    );
    piiRemovedCount += piiRemoved;
    sheets.push(parsedSheet);
    allWarnings.push(...parsedSheet.warnings);
    if (parsedSheet.academicYear) {
      yearsSet.add(parsedSheet.academicYear);
    }
  }

  const academicYearsDetected = [...yearsSet].sort();
  const needsReview =
    sheets.length === 0 ||
    allWarnings.length > 0 ||
    academicYearsDetected.length > 1;

  return {
    connectorId: UAM_EPS_OFFER_CONNECTOR_ID,
    sheets,
    skippedSheets: workbook.skippedSheets,
    hiddenSheets: workbook.hiddenSheets,
    academicYearsDetected,
    piiRemovedCount,
    strippedPackageEntries: workbook.strippedEntries,
    strippedPiiMetadataEntries: workbook.strippedPiiMetadataEntries,
    warnings: allWarnings,
    needsReview,
  };
}
