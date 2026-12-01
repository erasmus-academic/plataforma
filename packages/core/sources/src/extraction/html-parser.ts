import { type HTMLElement, type Node, NodeType, parse } from "node-html-parser";
import { isBarePiiLabel, isInlinePiiLine, normalizePiiLabel } from "./pii.ts";
import { normalizeLine } from "./text.ts";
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
const AUTHOR_METADATA = new Set(["author", "dc.creator", "article:author"]);

export const MAX_HTML_BYTES = 5 * 1024 * 1024;
export const MAX_HTML_DEPTH = 128;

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

function assertHtmlDepth(root: HTMLElement): void {
  const pending = [{ element: root, depth: 0 }];
  while (pending.length > 0) {
    const next = pending.pop();
    if (!next) break;
    const { element, depth } = next;
    if (depth > MAX_HTML_DEPTH) {
      throw new RangeError("HTML extraction depth limit exceeded");
    }
    for (const child of element.childNodes) {
      if (child.nodeType === NodeType.ELEMENT_NODE) {
        pending.push({ element: child as HTMLElement, depth: depth + 1 });
      }
    }
  }
}

/** Redacts heading ranges in document order, including across nested wrappers. */
function stripPiiHeadings(root: HTMLElement, patterns?: RegExp[]): number {
  if (!patterns?.length) return 0;
  let blockedLevel: number | null = null;
  let dropped = 0;

  const visit = (parent: HTMLElement): boolean => {
    let keepParent = blockedLevel === null;
    parent.childNodes = parent.childNodes.filter((node) => {
      if (node.nodeType !== NodeType.ELEMENT_NODE) {
        return blockedLevel === null;
      }

      const element = node as HTMLElement;
      if (HEADING_TAGS.has(element.tagName)) {
        const title = normalizeLine(element.text);
        if (title) {
          const level = Number(element.tagName.slice(1));
          if (blockedLevel !== null && level <= blockedLevel) {
            blockedLevel = null;
          }
          if (blockedLevel === null && matchesAny(title, patterns)) {
            blockedLevel = level;
          }
          if (blockedLevel !== null) dropped++;
        }
        if (blockedLevel !== null) return false;
      } else if (!visit(element)) {
        return false;
      }
      keepParent = true;
      return true;
    });
    return keepParent;
  };

  visit(root);
  return dropped;
}

function rowCells(row: HTMLElement): HTMLElement[] {
  return row.childNodes.filter(
    (node): node is HTMLElement =>
      node.nodeType === NodeType.ELEMENT_NODE &&
      ((node as HTMLElement).tagName === "TH" ||
        (node as HTMLElement).tagName === "TD"),
  );
}

function tableRows(table: HTMLElement): HTMLElement[] {
  return table
    .querySelectorAll("tr")
    .filter((row) => row.closest("table") === table);
}

function stripPiiLabeledGroups(root: HTMLElement, patterns?: RegExp[]): number {
  if (!patterns?.length) return 0;
  let dropped = 0;
  for (const list of root.querySelectorAll("dl")) {
    let privateTerm = false;
    list.childNodes = list.childNodes.filter((node) => {
      if (node.nodeType !== NodeType.ELEMENT_NODE) return true;
      const item = node as HTMLElement;
      if (item.tagName === "DT") {
        privateTerm = isInlinePiiLine(normalizePiiLabel(item.text), patterns);
        return !privateTerm;
      } else if (item.tagName === "DD" && privateTerm) {
        if (normalizeLine(item.text)) dropped++;
        return false;
      }
      return true;
    });
  }
  for (const row of root.querySelectorAll("tr")) {
    const cells = rowCells(row);
    const label = cells[0];
    if (
      cells.length === 2 &&
      cells[1]?.tagName === "TD" &&
      ((label?.tagName === "TH" &&
        isInlinePiiLine(normalizePiiLabel(label.text), patterns)) ||
        (label?.tagName === "TD" && isBarePiiLabel(label.text, patterns)))
    ) {
      row.remove();
      dropped++;
    }
  }
  return dropped;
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
  observer?: {
    line: (text: string, nodes: Node[]) => void;
    heading: () => void;
  },
): string[] {
  const rawLines: string[] = [];
  let buffer = "";
  let textNodes: Node[] = [];

  const flush = () => {
    const cleaned = normalizeLine(buffer);
    buffer = "";
    if (cleaned && !shouldExcludeLine(cleaned, excludeLinePatterns)) {
      if (observer) observer.line(cleaned, textNodes);
      else rawLines.push(cleaned);
    }
    textNodes = [];
  };

  const walk = (node: Node) => {
    if (node.nodeType === NodeType.TEXT_NODE) {
      buffer += node.text;
      if (observer) textNodes.push(node);
      return;
    }
    if (node.nodeType !== NodeType.ELEMENT_NODE) return;

    const tag = (node as HTMLElement).tagName ?? "";
    if (tag === "BR") {
      flush();
      return;
    }

    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) flush();
    if (HEADING_TAGS.has(tag)) observer?.heading();

    if (tag === "TR" && !observer) {
      const values = readCellTexts(node as HTMLElement, excludeLinePatterns);
      const line = formatRow(values);
      if (!shouldExcludeLine(line, excludeLinePatterns)) {
        rawLines.push(line);
      }
      return;
    }

    for (const child of node.childNodes) {
      walk(child);
    }
    if (isBlock) flush();
  };

  walk(el);
  flush();
  return rawLines;
}

/** Redact source text before a field selector can select only a wrapped value. */
function stripPiiInlineText(
  root: HTMLElement,
  patterns?: RegExp[],
  excludeLinePatterns?: RegExp[],
): number {
  if (!patterns?.length) return 0;
  let dropped = 0;
  let awaitingValue = false;
  const privateNodes = new Set<Node>();
  extractInlineLinesFromElement(root, excludeLinePatterns, {
    heading: () => {
      awaitingValue = false;
    },
    line: (text, nodes) => {
      for (const line of text.split("\n")) {
        if (!line.trim()) continue;
        const labeled = isInlinePiiLine(line, patterns);
        if (labeled || awaitingValue) {
          for (const node of nodes) privateNodes.add(node);
        }
        if (labeled) dropped++;
        awaitingValue = labeled && isBarePiiLabel(line, patterns);
      }
    },
  });
  for (const node of privateNodes) node.parentNode?.removeChild(node);
  return dropped;
}

function readCellTexts(
  row: HTMLElement,
  excludeLinePatterns?: RegExp[],
): string[] {
  return rowCells(row)
    .map((cell) =>
      extractInlineLinesFromElement(cell, excludeLinePatterns).join("\n"),
    )
    .filter(Boolean);
}

function formatRow(values: string[]): string {
  return values.length === 2
    ? `${normalizePiiLabel(values[0] ?? "")}: ${values[1]}`
    : values.join(" | ");
}

function stripPiiTableColumns(
  root: HTMLElement,
  columnPatterns?: RegExp[],
): number {
  if (!columnPatterns || columnPatterns.length === 0) return 0;
  let droppedCount = 0;

  for (const table of root.querySelectorAll("table")) {
    const rows = tableRows(table);
    const headers = rows.filter((row) => row.parentNode?.tagName === "THEAD");
    const firstHeader = rows.find((row) =>
      rowCells(row).some((cell) => cell.tagName === "TH"),
    );
    const headerRows = new Set(
      headers.length ? headers : firstHeader ? [firstHeader] : [],
    );
    if (headerRows.size === 0) continue;

    const cells: {
      node: HTMLElement;
      start: number;
      end: number;
      header: boolean;
    }[] = [];
    const piiColumns = new Set<number>();
    let group: HTMLElement | null = null;
    const occupiedUntil = new Map<number, number>();

    rows.forEach((row, rowIndex) => {
      if (row.parentNode !== group) {
        group = row.parentNode;
        occupiedUntil.clear();
      }
      const header = headerRows.has(row);
      let column = 0;
      for (const node of rowCells(row)) {
        while ((occupiedUntil.get(column) ?? 0) > rowIndex) column++;
        const start = column;
        const end = start + cellSpan(node, "colspan");
        const rowSpan = cellSpan(node, "rowspan");
        const privateHeader =
          header && matchesAny(normalizeLine(node.text), columnPatterns);
        if (privateHeader || rowSpan !== 1) {
          for (; column < end; column++) {
            if (privateHeader) piiColumns.add(column);
            if (rowSpan !== 1) {
              occupiedUntil.set(
                column,
                Math.max(
                  occupiedUntil.get(column) ?? 0,
                  rowSpan === 0 ? rows.length : rowIndex + rowSpan,
                ),
              );
            }
          }
        }
        cells.push({ node, start, end, header });
        column = end;
      }
    });

    if (piiColumns.size === 0) continue;
    for (const { node, start, end, header } of cells) {
      let privateCell = false;
      for (let column = start; column < end && !privateCell; column++) {
        privateCell = piiColumns.has(column);
      }
      if (!privateCell) continue;
      if (!header && normalizeLine(node.text)) droppedCount++;
      node.remove();
    }
  }

  return droppedCount;
}

function cellSpan(cell: HTMLElement, attribute: "colspan" | "rowspan"): number {
  const raw = cell.getAttribute(attribute)?.trim() ?? "";
  const parsed = Number(/^\+?\d+/.exec(raw)?.[0] ?? 1);
  return attribute === "colspan"
    ? Math.max(1, Math.min(parsed, 1_000))
    : Math.min(parsed, 65_534);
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
  if (bytes.byteLength > MAX_HTML_BYTES) {
    throw new RangeError("HTML extraction byte limit exceeded");
  }
  const html = decodeHtmlBytes(
    bytes,
    contentType,
    profile.defaultEncoding ?? "utf-8",
  );
  const fullDom = parse(html, { comment: false });
  assertHtmlDepth(fullDom);

  // Count and discard personal metadata tags (never persisted).
  let droppedMetadataCount = 0;
  for (const meta of fullDom.querySelectorAll("meta")) {
    const isAuthor = ["name", "property"].some((attribute) =>
      AUTHOR_METADATA.has(
        meta.getAttribute(attribute)?.trim().toLowerCase() ?? "",
      ),
    );
    if (!isAuthor) continue;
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
  droppedPiiSectionsCount += stripPiiHeadings(
    scopedRoot,
    profile.pii?.sectionHeadingPatterns,
  );
  const inlinePatterns = profile.pii?.inlineLabelPatterns;
  const droppedPiiInlineZonesCount =
    stripPiiLabeledGroups(scopedRoot, inlinePatterns) +
    stripPiiInlineText(scopedRoot, inlinePatterns, profile.excludeLinePatterns);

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
          pendingTerm = normalizePiiLabel(normalizeLine(childEl.text));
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
        }
      }
      return;
    }

    if (tag === "TABLE") {
      const sec = getOrCreateDefaultSection(buildElementSelector(el));
      for (const row of tableRows(el)) {
        const cellTexts = readCellTexts(row, profile.excludeLinePatterns);
        if (cellTexts.length === 0) continue;
        const sel = buildElementSelector(row);
        const line = formatRow(cellTexts);
        if (shouldExcludeLine(line, profile.excludeLinePatterns)) continue;
        sec.lines.push(line);
        if (cellTexts.length === 2) {
          const [label, value] = cellTexts as [string, string];
          sec.pairs.push({
            label: normalizePiiLabel(label),
            value,
            page: null,
            section: sec.heading,
            selector: sel,
          });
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
      droppedPiiInlineZonesCount,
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
