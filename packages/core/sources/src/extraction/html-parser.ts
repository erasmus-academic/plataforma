import { type HTMLElement, NodeType, parse } from "node-html-parser";
import type {
  ConnectorExtractionProfile,
  KeyValuePair,
  StructuredDocument,
  StructuredSection,
} from "./types.ts";

const HEADING_TAGS = new Set(["H1", "H2", "H3", "H4", "H5", "H6"]);
const BLOCK_TAGS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "DD",
  "DIV",
  "DL",
  "DT",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "TBODY",
  "TD",
  "TFOOT",
  "TH",
  "THEAD",
  "TR",
  "UL",
]);

const NOISE_TAGS = ["script", "style", "noscript", "template", "svg", "iframe"];

const CHARSET_FROM_HEADER = /charset\s*=\s*["']?([a-z0-9._-]+)["']?/i;
const META_CHARSET = /<meta[^>]+charset\s*=\s*["']?([a-z0-9._-]+)["']?/i;

export type SelectorMatch = {
  text: string;
  selector: string;
  section: string | null;
};

export type ParsedHtmlResult = {
  document: StructuredDocument;
  querySelectorAll: (selector: string) => SelectorMatch[];
};

function normalizeEncodingLabel(
  raw: string | null | undefined,
): "utf-8" | "iso-8859-1" | "windows-1252" | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  if (lower === "utf-8" || lower === "utf8") return "utf-8";
  if (
    lower === "iso-8859-1" ||
    lower === "iso_8859-1" ||
    lower === "latin1" ||
    lower === "latin-1" ||
    lower === "l1"
  ) {
    return "iso-8859-1";
  }
  if (
    lower === "windows-1252" ||
    lower === "cp1252" ||
    lower === "x-cp1252" ||
    lower === "win-1252"
  ) {
    return "windows-1252";
  }
  return null;
}

/** Decodes HTML bytes honoring Content-Type charset, <meta charset> or profile fallback. */
export function decodeHtmlBytes(
  bytes: Uint8Array,
  contentType?: string | null,
  defaultEncoding: "utf-8" | "iso-8859-1" | "windows-1252" = "utf-8",
): string {
  const fromHeader = normalizeEncodingLabel(
    contentType ? CHARSET_FROM_HEADER.exec(contentType)?.[1] : null,
  );
  if (fromHeader) {
    return new TextDecoder(fromHeader).decode(bytes);
  }

  // Peek at the ASCII prefix (first 2 KiB) to honor <meta charset="...">
  // before choosing the final decoder.
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
  const fromMeta = normalizeEncodingLabel(META_CHARSET.exec(head)?.[1]);
  const encoding = fromMeta ?? defaultEncoding;
  return new TextDecoder(encoding).decode(bytes);
}

export function normalizeLine(raw: string): string {
  return raw
    .replace(/\u00a0/g, " ")
    .replace(/[\t\r\f\v]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();
}

function shouldExcludeLine(line: string, patterns?: RegExp[]): boolean {
  if (!line) return true;
  if (!patterns || patterns.length === 0) return false;
  return patterns.some((re) => {
    re.lastIndex = 0;
    return re.test(line);
  });
}

function matchesAny(text: string, patterns?: RegExp[]): boolean {
  if (!patterns || patterns.length === 0) return false;
  return patterns.some((re) => {
    re.lastIndex = 0;
    return re.test(text);
  });
}

function buildElementSelector(el: HTMLElement): string {
  const parts: string[] = [];
  let current: HTMLElement | null = el;
  while (current?.tagName) {
    const tag = current.tagName.toLowerCase();
    const id = current.getAttribute("id")?.trim();
    if (id) {
      parts.unshift(`${tag}#${id}`);
      break;
    }
    const parent = current.parentNode as HTMLElement | null;
    if (parent?.childNodes) {
      const sameTagSiblings = parent.childNodes.filter(
        (n) =>
          n.nodeType === NodeType.ELEMENT_NODE &&
          (n as HTMLElement).tagName === current?.tagName,
      );
      if (sameTagSiblings.length > 1) {
        const idx = sameTagSiblings.indexOf(current) + 1;
        parts.unshift(`${tag}:nth-of-type(${idx})`);
      } else {
        parts.unshift(tag);
      }
    } else {
      parts.unshift(tag);
    }
    current = parent?.tagName ? parent : null;
  }
  return parts.join(" > ");
}

function extractInlineLinesFromElement(
  el: HTMLElement,
  excludeLinePatterns?: RegExp[],
): string[] {
  const rawLines: string[] = [];
  let buffer = "";

  const flush = () => {
    const cleaned = normalizeLine(buffer);
    buffer = "";
    if (cleaned && !shouldExcludeLine(cleaned, excludeLinePatterns)) {
      rawLines.push(cleaned);
    }
  };

  const walk = (node: {
    nodeType: NodeType;
    text?: string;
    childNodes?: unknown[];
    tagName?: string;
  }) => {
    if (node.nodeType === NodeType.TEXT_NODE) {
      buffer += node.text ?? "";
      return;
    }
    if (node.nodeType !== NodeType.ELEMENT_NODE) return;

    const tag = (node.tagName ?? "").toUpperCase();
    if (tag === "BR") {
      flush();
      return;
    }

    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) flush();

    if (tag === "TR") {
      const cells = ((node.childNodes ?? []) as HTMLElement[]).filter(
        (c) =>
          c.nodeType === NodeType.ELEMENT_NODE &&
          (c.tagName === "TH" || c.tagName === "TD"),
      );
      const cellTexts = cells
        .map((c) => normalizeLine(c.text))
        .filter((t) => t.length > 0);
      if (cellTexts.length === 2) {
        const line = `${cellTexts[0]}: ${cellTexts[1]}`;
        if (!shouldExcludeLine(line, excludeLinePatterns)) {
          rawLines.push(line);
        }
      } else if (cellTexts.length > 0) {
        const line = cellTexts.join(" | ");
        if (!shouldExcludeLine(line, excludeLinePatterns)) {
          rawLines.push(line);
        }
      }
      return;
    }

    for (const child of (node.childNodes ?? []) as HTMLElement[]) {
      walk(child);
    }
    if (isBlock) flush();
  };

  walk(el);
  flush();
  return rawLines;
}

function stripPiiTableColumns(
  root: HTMLElement,
  columnPatterns?: RegExp[],
): number {
  if (!columnPatterns || columnPatterns.length === 0) return 0;
  let droppedCount = 0;

  for (const table of root.querySelectorAll("table")) {
    const rows = table.querySelectorAll("tr");
    if (rows.length === 0) continue;

    // Identify column indices whose header cell matches a PII column pattern.
    const piiColumns = new Set<number>();
    const headerRow =
      table.querySelector("thead tr") ??
      rows.find((row) => row.querySelectorAll("th").length > 0);
    if (!headerRow) continue;

    const headerCells = headerRow.childNodes.filter(
      (n): n is HTMLElement =>
        n.nodeType === NodeType.ELEMENT_NODE &&
        ((n as HTMLElement).tagName === "TH" ||
          (n as HTMLElement).tagName === "TD"),
    );

    headerCells.forEach((cell, idx) => {
      if (matchesAny(normalizeLine(cell.text), columnPatterns)) {
        piiColumns.add(idx);
      }
    });

    if (piiColumns.size === 0) continue;

    for (const row of rows) {
      const cells = row.childNodes.filter(
        (n): n is HTMLElement =>
          n.nodeType === NodeType.ELEMENT_NODE &&
          ((n as HTMLElement).tagName === "TH" ||
            (n as HTMLElement).tagName === "TD"),
      );
      for (const colIdx of piiColumns) {
        const cell = cells[colIdx];
        if (!cell) continue;
        const hadNonEmptyContent =
          row !== headerRow && normalizeLine(cell.text).length > 0;
        cell.remove();
        if (hadNonEmptyContent) droppedCount++;
      }
    }
  }

  return droppedCount;
}

function extractInlineKeyValue(
  line: string,
  section: string | null,
  selector: string | null,
): KeyValuePair | null {
  const colonIdx = line.indexOf(":");
  if (colonIdx <= 0 || colonIdx > 80) return null;
  const label = line.slice(0, colonIdx).trim();
  const value = line.slice(colonIdx + 1).trim();
  if (!label || !value) return null;
  // Avoid false positives on URLs (e.g. "https://...")
  if (value.startsWith("//")) return null;
  return { label, value, page: null, section, selector };
}

/**
 * Deterministically parses HTML into structured sections while stripping
 * technical noise, `<meta name="author">`, declared PII selectors, and
 * declared PII table columns before any text is read.
 */
export function parseHtmlDocument(
  bytes: Uint8Array,
  profile: ConnectorExtractionProfile,
  contentType?: string | null,
): ParsedHtmlResult {
  const html = decodeHtmlBytes(
    bytes,
    contentType,
    profile.defaultEncoding ?? "utf-8",
  );
  const fullDom = parse(html, { comment: false });

  // Count and discard personal metadata tags (never persisted).
  let droppedMetadataCount = 0;
  for (const meta of fullDom.querySelectorAll('meta[name="author"]')) {
    const content = meta.getAttribute("content")?.trim() ?? "";
    if (content.length > 0) droppedMetadataCount++;
    meta.remove();
  }

  // Remove non-content elements across the document.
  for (const tag of NOISE_TAGS) {
    for (const el of fullDom.querySelectorAll(tag)) {
      el.remove();
    }
  }

  const scopedRoot = profile.rootSelector
    ? fullDom.querySelector(profile.rootSelector)
    : (fullDom.querySelector("body") ?? fullDom);

  if (!scopedRoot) {
    return {
      document: {
        format: "html",
        pages: [],
        sections: [],
        droppedMetadataCount,
        droppedPiiSectionsCount: 0,
        droppedPiiTableColumnsCount: 0,
      },
      querySelectorAll: () => [],
    };
  }

  // Strip technical non-PII noise selectors.
  for (const selector of profile.excludeSelectors ?? []) {
    for (const el of scopedRoot.querySelectorAll(selector)) {
      el.remove();
    }
  }

  // Layer 1 PII removal: strip declared PII selectors completely before reading text.
  let droppedPiiSectionsCount = 0;
  for (const selector of profile.pii?.sectionSelectors ?? []) {
    for (const el of scopedRoot.querySelectorAll(selector)) {
      el.remove();
      droppedPiiSectionsCount++;
    }
  }

  // Layer 1 PII removal: strip declared PII table columns before reading text.
  const droppedPiiTableColumnsCount = stripPiiTableColumns(
    scopedRoot,
    profile.pii?.tableColumnPatterns,
  );

  // Walk the sanitized DOM in document order to build sections.
  const sections: StructuredSection[] = [];
  const headingStack: { level: number; title: string }[] = [];

  let currentSection: StructuredSection | null = null;
  let sectionSeq = 0;

  const ensureSection = (
    heading: string | null,
    selector: string | null,
    path: string[],
  ): StructuredSection => {
    const sec: StructuredSection = {
      id: `s${sectionSeq++}`,
      heading,
      path: [...path],
      page: null,
      selector,
      lines: [],
      text: "",
      pairs: [],
    };
    sections.push(sec);
    currentSection = sec;
    return sec;
  };

  const getOrCreateDefaultSection = (selector: string | null) => {
    if (currentSection) return currentSection;
    return ensureSection(
      null,
      selector,
      headingStack.map((h) => h.title),
    );
  };

  const addLine = (
    sec: StructuredSection,
    line: string,
    selector: string | null,
  ) => {
    if (shouldExcludeLine(line, profile.excludeLinePatterns)) return;
    sec.lines.push(line);
    const kv = extractInlineKeyValue(line, sec.heading, selector);
    if (kv) sec.pairs.push(kv);
  };

  const visitElement = (el: HTMLElement) => {
    const tag = (el.tagName ?? "").toUpperCase();

    if (HEADING_TAGS.has(tag)) {
      const title = normalizeLine(el.text);
      if (!title) return;
      const level = Number.parseInt(tag.slice(1), 10);
      while (
        headingStack.length > 0 &&
        (headingStack[headingStack.length - 1]?.level ?? 0) >= level
      ) {
        headingStack.pop();
      }
      headingStack.push({ level, title });
      ensureSection(
        title,
        buildElementSelector(el),
        headingStack.map((h) => h.title),
      );
      return;
    }

    if (tag === "DL") {
      const sec = getOrCreateDefaultSection(buildElementSelector(el));
      let pendingTerm: string | null = null;
      for (const child of el.childNodes) {
        if (child.nodeType !== NodeType.ELEMENT_NODE) continue;
        const childEl = child as HTMLElement;
        const childTag = childEl.tagName.toUpperCase();
        if (childTag === "DT") {
          pendingTerm = normalizeLine(childEl.text);
        } else if (childTag === "DD") {
          const valLines = extractInlineLinesFromElement(
            childEl,
            profile.excludeLinePatterns,
          );
          const val = valLines.join("\n").trim();
          const sel = buildElementSelector(childEl);
          if (pendingTerm && val) {
            sec.pairs.push({
              label: pendingTerm,
              value: val,
              page: null,
              section: sec.heading,
              selector: sel,
            });
            sec.lines.push(`${pendingTerm}: ${val}`);
          } else {
            for (const line of valLines) {
              addLine(sec, line, sel);
            }
          }
          pendingTerm = null;
        }
      }
      return;
    }

    if (tag === "TABLE") {
      const sec = getOrCreateDefaultSection(buildElementSelector(el));
      for (const row of el.querySelectorAll("tr")) {
        const cells = row.childNodes.filter(
          (n): n is HTMLElement =>
            n.nodeType === NodeType.ELEMENT_NODE &&
            ((n as HTMLElement).tagName === "TH" ||
              (n as HTMLElement).tagName === "TD"),
        );
        const cellTexts = cells
          .map((c) => normalizeLine(c.text))
          .filter((t) => t.length > 0);
        if (cellTexts.length === 0) continue;
        const sel = buildElementSelector(row);
        if (cellTexts.length === 2) {
          const [label, value] = cellTexts as [string, string];
          const line = `${label}: ${value}`;
          if (!shouldExcludeLine(line, profile.excludeLinePatterns)) {
            sec.lines.push(line);
            sec.pairs.push({
              label,
              value,
              page: null,
              section: sec.heading,
              selector: sel,
            });
          }
        } else {
          const line = cellTexts.join(" | ");
          if (!shouldExcludeLine(line, profile.excludeLinePatterns)) {
            sec.lines.push(line);
          }
        }
      }
      return;
    }

    // Leaf text blocks (p, li, pre, blockquote) or containers without nested headings/tables/dls.
    const hasStructuredDescendants =
      el.querySelector("h1, h2, h3, h4, h5, h6, table, dl") !== null;

    if (!hasStructuredDescendants && BLOCK_TAGS.has(tag)) {
      const sel = buildElementSelector(el);
      const lines = extractInlineLinesFromElement(
        el,
        profile.excludeLinePatterns,
      );
      if (lines.length > 0) {
        const sec = getOrCreateDefaultSection(sel);
        for (const line of lines) {
          addLine(sec, line, sel);
        }
      }
      return;
    }

    for (const child of el.childNodes) {
      if (child.nodeType === NodeType.ELEMENT_NODE) {
        visitElement(child as HTMLElement);
      } else if (child.nodeType === NodeType.TEXT_NODE) {
        const cleaned = normalizeLine(child.text);
        if (cleaned) {
          const sec = getOrCreateDefaultSection(buildElementSelector(el));
          addLine(sec, cleaned, buildElementSelector(el));
        }
      }
    }
  };

  visitElement(scopedRoot);

  // Finalize section texts and drop completely empty non-heading sections.
  const finalizedSections = sections
    .map((sec) => ({
      ...sec,
      text: sec.lines.join("\n"),
    }))
    .filter((sec) => sec.heading !== null || sec.text.length > 0);

  return {
    document: {
      format: "html",
      pages: [],
      sections: finalizedSections,
      droppedMetadataCount,
      droppedPiiSectionsCount,
      droppedPiiTableColumnsCount,
    },
    querySelectorAll: (selector: string): SelectorMatch[] => {
      const matches: SelectorMatch[] = [];
      for (const node of scopedRoot.querySelectorAll(selector)) {
        const lines = extractInlineLinesFromElement(
          node,
          profile.excludeLinePatterns,
        );
        const text = lines.join("\n").trim();
        if (!text) continue;
        matches.push({
          text,
          selector: buildElementSelector(node),
          section: null,
        });
      }
      return matches;
    },
  };
}
