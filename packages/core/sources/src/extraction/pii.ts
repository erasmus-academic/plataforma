import { normalizeLine } from "./html-parser.ts";
import type {
  KeyValuePair,
  PiiProfileRules,
  PiiRemovalBreakdown,
  StructuredDocument,
  StructuredSection,
} from "./types.ts";

const MAILTO_PATTERN =
  /\bmailto:[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gi;
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

// Explicit labeled phone numbers (e.g. "Tel: +34 91 488 70 00", "Phone: 914-887-000").
const LABELED_PHONE_PATTERN =
  /\b(?:tel(?:[eé]fono)?|tfno|tlf|phone|mobile|m[oó]vil|fax|ext)\.?\s*[:#]?\s*(?:\+|00)?\d(?:[\d\s().-]{6,18}\d)/gi;

// International phone numbers starting with +CC or 00CC followed by at least 7 digits.
const INTERNATIONAL_PHONE_PATTERN =
  /(?<![\w/])(?:\+|00)[1-9]\d{0,2}(?:[\s().-]*\d){7,13}(?!\w)/g;

// Grouped local phone numbers (9 to 12 digits in standard 2-3-2-2 / 3-3-3 / 3-2-2-2 blocks).
// Guarded by negative lookarounds so course codes (e.g. "S02-CSC-1SO-00036-00") and dates
// (e.g. "2026-12-01") are never falsely matched.
const GROUPED_LOCAL_PHONE_PATTERN =
  /(?<![A-Za-z0-9/-])(?:\d{3}[\s.-]\d{3}[\s.-]\d{3,4}|\d{2}[\s.-]\d{3}[\s.-]\d{2}[\s.-]\d{2}|\d{3}[\s.-]\d{2}[\s.-]\d{2}[\s.-]\d{2})(?![A-Za-z0-9/-])/g;

export function emptyPiiBreakdown(): PiiRemovalBreakdown {
  return {
    metadata: 0,
    sections: 0,
    tableColumns: 0,
    inlineZones: 0,
    emails: 0,
    phones: 0,
    personalUrls: 0,
  };
}

export function addPiiBreakdown(
  target: PiiRemovalBreakdown,
  delta: PiiRemovalBreakdown,
): void {
  target.metadata += delta.metadata;
  target.sections += delta.sections;
  target.tableColumns += delta.tableColumns;
  target.inlineZones += delta.inlineZones;
  target.emails += delta.emails;
  target.phones += delta.phones;
  target.personalUrls += delta.personalUrls;
}

export function sumPiiBreakdown(breakdown: PiiRemovalBreakdown): number {
  return (
    breakdown.metadata +
    breakdown.sections +
    breakdown.tableColumns +
    breakdown.inlineZones +
    breakdown.emails +
    breakdown.phones +
    breakdown.personalUrls
  );
}

function matchesAny(text: string, patterns?: RegExp[]): boolean {
  if (!patterns || patterns.length === 0) return false;
  return patterns.some((re) => {
    re.lastIndex = 0;
    return re.test(text);
  });
}

function ensureGlobal(re: RegExp): RegExp {
  const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
  return new RegExp(re.source, flags);
}

function countDigits(value: string): number {
  let count = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 48 && code <= 57) count++;
  }
  return count;
}

function tidyAfterScrub(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      normalizeLine(
        line
          .replace(/\(\s*[,;/|-]*\s*\)/g, " ")
          .replace(/\[\s*[,;/|-]*\s*\]/g, " ")
          .replace(/\s*[,;|]\s*[,;|]+/g, ", ")
          .replace(/^\s*[,;|/-]+\s*/, "")
          .replace(/\s*[,;|/-]+\s*$/, ""),
      ),
    )
    .filter((line) => line.length > 0)
    .join("\n");
}

export type ScrubTextResult = {
  text: string;
  breakdown: PiiRemovalBreakdown;
};

/**
 * Pattern-based PII scrubbing applied to every text fragment and extracted
 * field before persistence: strips emails, phone numbers and configured
 * personal directory URLs while keeping course codes, dates and decimal
 * credits intact.
 */
export function scrubPiiText(
  input: string,
  rules?: PiiProfileRules,
): ScrubTextResult {
  const breakdown = emptyPiiBreakdown();
  if (!input) return { text: "", breakdown };

  let text = input;

  // 1. Personal URLs declared by the connector profile.
  for (const pattern of rules?.personalUrlPatterns ?? []) {
    const globalRe = ensureGlobal(pattern);
    text = text.replace(globalRe, () => {
      breakdown.personalUrls++;
      return " ";
    });
  }

  // 2. Emails (mailto: links first, then bare addresses).
  text = text.replace(MAILTO_PATTERN, () => {
    breakdown.emails++;
    return " ";
  });
  text = text.replace(EMAIL_PATTERN, () => {
    breakdown.emails++;
    return " ";
  });

  // 3. Phone numbers (labeled -> international -> grouped local).
  text = text.replace(LABELED_PHONE_PATTERN, (match) => {
    if (countDigits(match) < 7) return match;
    breakdown.phones++;
    return " ";
  });
  text = text.replace(INTERNATIONAL_PHONE_PATTERN, (match) => {
    if (countDigits(match) < 8) return match;
    breakdown.phones++;
    return " ";
  });
  text = text.replace(GROUPED_LOCAL_PHONE_PATTERN, (match) => {
    if (countDigits(match) < 9) return match;
    breakdown.phones++;
    return " ";
  });

  return {
    text: tidyAfterScrub(text),
    breakdown,
  };
}

export function isInlinePiiLine(line: string, patterns?: RegExp[]): boolean {
  if (!patterns || patterns.length === 0) return false;
  if (matchesAny(line, patterns)) return true;
  const colonIdx = line.indexOf(":");
  if (colonIdx > 0 && colonIdx <= 80) {
    const label = line.slice(0, colonIdx).trim();
    if (matchesAny(label, patterns)) return true;
  }
  return false;
}

export type SanitizedDocumentResult = {
  document: StructuredDocument;
  breakdown: PiiRemovalBreakdown;
  totalRemoved: number;
};

/**
 * Applies Layer 2 (connector-declared PII sections and inline zones) and
 * Layer 3 (pattern scrubbing of emails, phones and personal URLs) over a
 * parsed StructuredDocument. Never returns or stores the removed PII values.
 */
export function sanitizeDocumentPii(
  document: StructuredDocument,
  rules?: PiiProfileRules,
): SanitizedDocumentResult {
  const breakdown = emptyPiiBreakdown();
  breakdown.metadata = document.droppedMetadataCount;
  breakdown.sections = document.droppedPiiSectionsCount;
  breakdown.tableColumns = document.droppedPiiTableColumnsCount;

  const cleanSections: StructuredSection[] = [];

  for (const section of document.sections) {
    const headingMatchesPii =
      (section.heading !== null &&
        matchesAny(section.heading, rules?.sectionHeadingPatterns)) ||
      section.path.some((h) => matchesAny(h, rules?.sectionHeadingPatterns));

    if (headingMatchesPii) {
      breakdown.sections++;
      continue;
    }

    const cleanHeading =
      section.heading !== null
        ? scrubPiiText(section.heading, rules)
        : { text: "", breakdown: emptyPiiBreakdown() };
    addPiiBreakdown(breakdown, cleanHeading.breakdown);

    const cleanLines: string[] = [];
    for (const line of section.lines) {
      if (isInlinePiiLine(line, rules?.inlineLabelPatterns)) {
        breakdown.inlineZones++;
        continue;
      }
      const scrubbed = scrubPiiText(line, rules);
      addPiiBreakdown(breakdown, scrubbed.breakdown);
      if (scrubbed.text.length > 0) {
        cleanLines.push(scrubbed.text);
      }
    }

    const cleanPairs: KeyValuePair[] = [];
    for (const pair of section.pairs) {
      if (
        matchesAny(pair.label, rules?.inlineLabelPatterns) ||
        matchesAny(`${pair.label}: ${pair.value}`, rules?.inlineLabelPatterns)
      ) {
        // Only increment inlineZones if this pair was not already counted via `section.lines`.
        const expectedLine = `${pair.label}: ${pair.value}`;
        const wasInLines = section.lines.some((l) => l === expectedLine);
        if (!wasInLines) {
          breakdown.inlineZones++;
        }
        continue;
      }
      const scrubbedVal = scrubPiiText(pair.value, rules);
      // Avoid double-counting pattern removals that were already counted in `section.lines`.
      if (scrubbedVal.text.length > 0) {
        cleanPairs.push({
          ...pair,
          section: cleanHeading.text || null,
          value: scrubbedVal.text,
        });
      }
    }

    const text = cleanLines.join("\n");
    if (cleanHeading.text || text.length > 0) {
      cleanSections.push({
        ...section,
        heading: cleanHeading.text || null,
        path: section.path
          .map((h) => scrubPiiText(h, rules).text)
          .filter(Boolean),
        lines: cleanLines,
        text,
        pairs: cleanPairs,
      });
    }
  }

  // Also sanitize page texts for PDFs so no raw PII remains in the returned document.
  const cleanPages = document.pages.map((page) => {
    const pageSections = cleanSections.filter(
      (s) => s.page === page.pageNumber,
    );
    const lines = pageSections.flatMap((s) =>
      s.heading ? [s.heading, ...s.lines] : s.lines,
    );
    return {
      pageNumber: page.pageNumber,
      lines,
      text: lines.join("\n"),
    };
  });

  return {
    document: {
      ...document,
      pages: cleanPages,
      sections: cleanSections,
    },
    breakdown,
    totalRemoved: sumPiiBreakdown(breakdown),
  };
}
