import { normalizeLine } from "./text.ts";
import type {
  FieldExtractionRule,
  FragmentLocator,
  KeyValuePair,
  StructuredDocument,
  StructuredSection,
} from "./types.ts";

type Declaration = {
  text: string;
  qualifiers: string[];
  locator: FragmentLocator | null;
};

export function declarationTextKey(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function matches(value: string, pattern: RegExp): boolean {
  pattern.lastIndex = 0;
  return pattern.test(value);
}

const CONDITIONAL_LANGUAGE_PATTERN =
  /(?:\b(?:19|20)\d{2}\b|:|\b(?:except|unless|depends|upon\s+request|if\s+needed|semester|spring|autumn|fall|winter|summer|only\s+in|will\s+be)\b)/i;

export function isConditionalOrUnstructuredLanguage(
  raw: string,
  parsedParts: readonly string[],
): boolean {
  if (CONDITIONAL_LANGUAGE_PATTERN.test(raw)) return true;
  return parsedParts.some((part) => part.split(/\s+/).length > 3);
}

export function parseLanguagesList(raw: string): string[] {
  const parts = raw
    .split(/(?:,|;|\/|\||\band\b|\by\b)/i)
    .map((part) => normalizeLine(part))
    .filter((part) => part.length > 0);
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

function languageListKey(text: string): string {
  return JSON.stringify(
    [...new Set(parseLanguagesList(text).map(declarationTextKey))].sort(),
  );
}

function locator(
  section: StructuredSection,
  text: string,
  startOffset: number,
  selector: string | null,
): FragmentLocator {
  return {
    page: section.page,
    section: section.heading,
    selector,
    startOffset,
    endOffset: startOffset + text.length,
  };
}

/** A heading that merely wraps labeled values does not declare them twice. */
function isWrapped(section: StructuredSection, pairs: KeyValuePair[]): boolean {
  if (
    pairs.length === 0 ||
    pairs.some(({ valueOffset }) => valueOffset === undefined)
  )
    return false;
  let end = 0;
  for (const pair of pairs) {
    const start = pair.valueOffset ?? 0;
    const label = section.text
      .slice(end, start)
      .trim()
      .replace(/^\||[:：|]$/g, "")
      .trim();
    if (label !== pair.label) return false;
    end = start + pair.value.length;
  }
  return section.text.slice(end).trim().length === 0;
}

export function resolveHtmlDeclarations(
  document: StructuredDocument,
  rules: FieldExtractionRule[],
  options: {
    field: "period" | "languages";
    comparisonKey?: (text: string) => string;
    conditionalPattern?: RegExp;
    isPlaceholder: (text: string) => boolean;
  },
) {
  const labeled: Declaration[] = [];
  const details: Declaration[] = [];
  for (const section of document.sections) {
    const { heading, text } = section;
    const detailHeading =
      heading &&
      rules.some(
        ({ sectionHeadingPattern }) =>
          sectionHeadingPattern && matches(heading, sectionHeadingPattern),
      )
        ? heading
        : null;
    const pairs = section.pairs.filter(({ label }) =>
      rules.some(
        ({ labelPattern }) => labelPattern && matches(label, labelPattern),
      ),
    );
    for (const pair of pairs) {
      labeled.push({
        text: pair.value,
        qualifiers: detailHeading ? [pair.label, detailHeading] : [pair.label],
        locator:
          pair.valueOffset === undefined
            ? null
            : locator(section, pair.value, pair.valueOffset, pair.selector),
      });
    }
    if (detailHeading && text && !isWrapped(section, pairs)) {
      details.push({
        text,
        qualifiers: [detailHeading],
        locator: locator(section, text, 0, section.selector),
      });
    }
  }

  const declarations = [...labeled, ...details];
  const present = declarations.filter(
    ({ text }) => !options.isPlaceholder(text),
  );
  const { field, conditionalPattern } = options;
  const comparisonKey =
    field === "languages"
      ? languageListKey
      : (options.comparisonKey ?? declarationTextKey);
  const keys = new Set(present.map(({ text }) => comparisonKey(text)));
  const conditional = declarations.some(
    ({ text, qualifiers }) =>
      (field === "languages" &&
        isConditionalOrUnstructuredLanguage(text, parseLanguagesList(text))) ||
      (conditionalPattern &&
        [text, ...qualifiers].some((value) =>
          matches(value, conditionalPattern),
        )),
  );
  const reasons: string[] = [];
  if (present.length === 0 && declarations.length > 0)
    reasons.push("placeholder");
  if (keys.size > 1) reasons.push("conflicting_values");
  if (present.some(({ locator }) => !locator))
    reasons.push("unlocatable_evidence");
  if (conditional)
    reasons.push(
      field === "period" ? "conditional_period" : "conditional_language",
    );
  return {
    declarations,
    reasons,
    value: reasons.length === 0 ? (present[0]?.text ?? null) : null,
  };
}
