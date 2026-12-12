import { type HTMLElement, type Node, NodeType, parse } from "node-html-parser";
import { originalHtmlSelectors } from "./html-anchors.ts";
import {
  isBarePiiLabel,
  isInlinePiiLine,
  isWrappedNamePart,
  normalizePiiLabel,
} from "./pii.ts";
import { normalizeLine } from "./text.ts";
import type {
  ConnectorExtractionProfile,
  GuardedHtmlSelector,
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
const MAX_INLINE_IMAGE_DOCUMENT_BYTES = 8 * 1024 * 1024;
export const MAX_HTML_DEPTH = 128;

const CHARSET_FROM_HEADER = /charset\s*=\s*["']?([a-z0-9._-]+)["']?/i;
const META_CHARSET = /<meta[^>]+charset\s*=\s*["']?([a-z0-9._-]+)["']?/i;

export type SelectorMatch = {
  text: string;
  selector: string | null;
  section: string | null;
};

export type ParsedHtmlResult = {
  document: StructuredDocument;
  querySelectorAll: (selector: string | GuardedHtmlSelector) => SelectorMatch[];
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
function stripPiiHeadings(
  root: HTMLElement,
  patterns?: RegExp[],
  customHeadings: ReadonlySet<HTMLElement> = new Set(),
): number {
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
      const isHeading =
        HEADING_TAGS.has(element.tagName) || customHeadings.has(element);
      if (isHeading) {
        const title = normalizeLine(element.text);
        if (title) {
          const level = HEADING_TAGS.has(element.tagName)
            ? Number(element.tagName.slice(1))
            : 2;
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

function stripPiiDlChildren(
  container: HTMLElement,
  patterns: RegExp[],
  isGroupDiv: boolean,
): number {
  let dropped = 0;
  let privateTerm = false;

  container.childNodes = container.childNodes.filter((node) => {
    if (node.nodeType === NodeType.TEXT_NODE) {
      if (isGroupDiv && privateTerm) {
        if (normalizeLine(node.text)) dropped++;
        return false;
      }
      return true;
    }
    if (node.nodeType !== NodeType.ELEMENT_NODE) return true;

    const item = node as HTMLElement;
    const tag = item.tagName.toUpperCase();
    if (tag === "DIV") {
      privateTerm = false;
      dropped += stripPiiDlChildren(item, patterns, true);
      return item.childNodes.some((child) =>
        child.nodeType === NodeType.ELEMENT_NODE
          ? true
          : child.nodeType === NodeType.TEXT_NODE &&
            normalizeLine(child.text).length > 0,
      );
    }
    if (tag === "DT") {
      privateTerm = isInlinePiiLine(normalizePiiLabel(item.text), patterns);
      return !privateTerm;
    }
    if (tag === "DD") {
      if (privateTerm) {
        if (normalizeLine(item.text)) dropped++;
        return false;
      }
      return true;
    }
    if (isGroupDiv && privateTerm) {
      if (normalizeLine(item.text)) dropped++;
      return false;
    }
    return true;
  });

  return dropped;
}

// A name label can be a heading between two academic paragraphs. Remove the
// field before reading heading ranges, including surnames wrapped in extra P's.
function stripHtmlNames(root: HTMLElement, patterns?: RegExp[]) {
  let dropped = 0;
  let ambiguous = false;
  if (!patterns?.length) return { dropped, ambiguous };
  for (const label of root.querySelectorAll("h1,h2,h3,h4,h5,h6,p")) {
    const text = normalizeLine(label.text);
    if (!isInlinePiiLine(text, patterns)) continue;
    let node = label.nextElementSibling;
    let awaitingValue = isBarePiiLabel(text, patterns);
    if (awaitingValue && node?.tagName !== "P" && node?.tagName !== "DIV")
      continue;
    label.remove();
    dropped++;
    // A filled heading ends at the heading boundary. Paragraphs can wrap.
    if (!awaitingValue && label.tagName !== "P") continue;
    while (node?.tagName === "P" || node?.tagName === "DIV") {
      if (node.querySelector("h1,h2,h3,h4,h5,h6,table")) break;
      const line = normalizeLine(node.text);
      if (!awaitingValue && !isWrappedNamePart(line)) break;
      if (!awaitingValue) ambiguous = true;
      const next = node.nextElementSibling;
      node.remove();
      node = next;
      if (line) awaitingValue = false;
    }
  }
  return { dropped, ambiguous };
}

function stripPiiLabeledGroups(root: HTMLElement, patterns?: RegExp[]): number {
  if (!patterns?.length) return 0;
  let dropped = 0;
  for (const list of root.querySelectorAll("dl")) {
    dropped += stripPiiDlChildren(list, patterns, false);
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

function buildElementSelector(el: HTMLElement, useIds = true): string {
  const parts: string[] = [];
  let current: HTMLElement | null = el;
  while (current?.tagName) {
    const tag = current.tagName.toLowerCase();
    const id = current.getAttribute("id")?.trim();
    if (useIds && id) {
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
  customHeadings?: ReadonlySet<HTMLElement>,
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

    const element = node as HTMLElement;
    const tag = element.tagName ?? "";
    if (tag === "BR") {
      flush();
      return;
    }

    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) flush();
    if (HEADING_TAGS.has(tag) || customHeadings?.has(element)) {
      observer?.heading();
    }

    if (tag === "TR" && !observer) {
      const values = readRowCells(element, excludeLinePatterns).map(
        ({ text }) => text,
      );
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
  linePatterns?: RegExp[],
  customHeadings?: ReadonlySet<HTMLElement>,
): number {
  if (!patterns?.length && !linePatterns?.length) return 0;
  let dropped = 0;
  let awaitingValue = false;
  const privateNodes = new Set<Node>();
  extractInlineLinesFromElement(
    root,
    excludeLinePatterns,
    {
      heading: () => {
        awaitingValue = false;
      },
      line: (text, nodes) => {
        for (const line of text.split("\n")) {
          if (!line.trim()) continue;
          const lineMatched = matchesAny(line, linePatterns);
          const labeled = !lineMatched && isInlinePiiLine(line, patterns);
          if (lineMatched || labeled || awaitingValue) {
            for (const node of nodes) privateNodes.add(node);
          }
          if (lineMatched) {
            dropped++;
            awaitingValue = false;
          } else if (labeled) {
            dropped++;
            awaitingValue = isBarePiiLabel(line, patterns);
          } else {
            awaitingValue = false;
          }
        }
      },
    },
    customHeadings,
  );
  for (const node of privateNodes) node.parentNode?.removeChild(node);
  return dropped;
}

function readRowCells(row: HTMLElement, excludeLinePatterns?: RegExp[]) {
  return rowCells(row)
    .map((node) => {
      const lines = extractInlineLinesFromElement(node, excludeLinePatterns);
      return { node, lines, text: lines.join("\n") };
    })
    .filter(({ text }) => text.length > 0);
}

function formatRow(values: string[]): string {
  return values.length === 2
    ? `${normalizePiiLabel(values[0] ?? "")}: ${values[1]}`
    : values.join(" | ");
}

function stripPiiTableColumns(
  root: HTMLElement,
  columnPatterns?: RegExp[],
  nameLabels?: RegExp[],
  academicLabels?: RegExp[],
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
    // TD-only headers may follow a spanning caption. A leading name label
    // could also introduce a key-value record: hide its value in either case.
    if (nameLabels?.length) {
      for (const row of rows) {
        const cells = rowCells(row);
        if (cells.length < 2 || !cells.every((c) => c.tagName === "TD"))
          continue;
        for (const [idx, cell] of cells.entries()) {
          if (!matchesAny(normalizeLine(cell.text), nameLabels)) continue;
          if (idx % 2 === 0 && cells.length % 2 === 0) {
            // This can be one of several key/value pairs in a single row.
            // Retain the column positions until the grid below is built.
            cells[idx + 1]?.set_content("");
            droppedCount++;
          }
          headerRows.add(row);
        }
      }
    }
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
      // Recognized academic keys below a TD-only name row aren't values.
      if (
        nameLabels?.length &&
        !header &&
        start === 0 &&
        end === 1 &&
        matchesAny(normalizePiiLabel(node.text), academicLabels)
      )
        continue;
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
  // Keep the original capture intact. Latin-1 maps bytes one-to-one, including
  // for UTF-8 documents. Only omit the payload, never the node or its alt text.
  let input = bytes;
  if (
    profile.compactInlineImages &&
    bytes.byteLength > MAX_HTML_BYTES &&
    bytes.byteLength <= MAX_INLINE_IMAGE_DOCUMENT_BYTES
  ) {
    const compact = Buffer.from(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength,
    )
      .toString("latin1")
      .replace(
        /(<img\s+(?:(?:alt|title|class|height|width)\s*=\s*(?:"[^"<>]{0,512}"|'[^'<>]{0,512}')\s+){0,4}src\s*=\s*(["'])data:image\/(?:jpeg|png);base64,)[a-z0-9+/]+={0,2}\2/gi,
        "$1$2",
      );
    input = Buffer.from(compact, "latin1");
  }
  if (input.byteLength > MAX_HTML_BYTES) {
    throw new RangeError("HTML extraction byte limit exceeded");
  }
  const html = decodeHtmlBytes(
    input,
    contentType,
    profile.defaultEncoding ?? "utf-8",
  );
  const originalAnchors = profile.originalHtmlAnchors
    ? originalHtmlSelectors(html, MAX_HTML_DEPTH, true)
    : null;
  const fullDom = parse(originalAnchors?.extractionSource ?? html, {
    comment: false,
  });
  assertHtmlDepth(fullDom);
  const collectDeclarations =
    profile.periodEvidence || profile.collectLanguageEvidence;
  const originalSelector =
    originalAnchors?.selectorFor ??
    (collectDeclarations
      ? originalHtmlSelectors(html, MAX_HTML_DEPTH).selectorFor
      : null);
  const locateElement = originalSelector ?? buildElementSelector;
  const selectorFor = (node: HTMLElement) => locateElement(node) ?? null;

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

  // Redacting a heading can make unrelated blocks appear adjacent. Preserve
  // the original anchors, never the text, and require the node to survive.
  type Anchor = { target: HTMLElement; path: string | null };
  const anchors = new Map<GuardedHtmlSelector, WeakMap<HTMLElement, Anchor>>();
  for (const rule of Object.values(profile.fields).flat()) {
    const selector = rule?.selector;
    if (!selector || typeof selector === "string") continue;
    const original = new WeakMap<HTMLElement, Anchor>();
    for (const node of scopedRoot.querySelectorAll(selector.css)) {
      if (selector.accepts(node)) {
        // Original IDs can themselves contain personal data.
        const target = selector.citePreviousHeading
          ? node.previousElementSibling
          : node;
        if (!target) continue;
        if (
          target !== node &&
          originalAnchors &&
          locateElement(node) === undefined
        )
          continue;
        const anchor = originalSelector
          ? originalSelector(target)
          : buildElementSelector(target, false);
        if (anchor !== undefined || !originalAnchors) {
          original.set(node, { target, path: anchor ?? null });
        }
      }
    }
    anchors.set(selector, original);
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

  // Collect connector-declared semantic headings (e.g. .b-detail__subtitle, td.TitleInfoCard).
  const customHeadingSet = new Set<HTMLElement>();
  for (const selector of profile.headingSelectors ?? []) {
    for (const el of scopedRoot.querySelectorAll(selector)) {
      customHeadingSet.add(el);
    }
  }

  // Layer 1 PII removal: strip declared PII table columns before reading text.
  const droppedPiiTableColumnsCount = stripPiiTableColumns(
    scopedRoot,
    profile.pii?.tableColumnPatterns,
    profile.pii?.htmlNameLabels,
    Object.values(profile.fields).flatMap((rules) =>
      rules.flatMap((rule) => (rule.labelPattern ? [rule.labelPattern] : [])),
    ),
  );
  const droppedNames = stripHtmlNames(scopedRoot, profile.pii?.htmlNameLabels);
  droppedPiiSectionsCount += stripPiiHeadings(
    scopedRoot,
    profile.pii?.sectionHeadingPatterns,
    customHeadingSet,
  );
  const inlinePatterns = profile.pii?.inlineLabelPatterns;
  const inlineLinePatterns = profile.pii?.inlineLinePatterns;
  const droppedPiiInlineZonesCount =
    droppedNames.dropped +
    stripPiiLabeledGroups(scopedRoot, inlinePatterns) +
    stripPiiInlineText(
      scopedRoot,
      inlinePatterns,
      profile.excludeLinePatterns,
      inlineLinePatterns,
      customHeadingSet,
    );

  // Track ancestors of surviving custom headings so container/table visitors descend into them.
  const customHeadingAncestors = new Set<HTMLElement>();
  for (const headingEl of customHeadingSet) {
    let parent = headingEl.parentNode as HTMLElement | null;
    while (parent && parent !== scopedRoot) {
      customHeadingAncestors.add(parent);
      parent = parent.parentNode as HTMLElement | null;
    }
  }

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
    if (kv) {
      const valueStart = line.indexOf(kv.value, line.indexOf(":") + 1);
      addPair(sec, kv.label, kv.value, selector, valueStart);
    }
  };

  // All pairs refer to the last section line, including multiline table rows.
  const addPair = (
    sec: StructuredSection,
    label: string,
    value: string,
    selector: string | null,
    column: number,
    labelSelector: string | null = selector,
  ) => {
    sec.pairs.push({
      label,
      value,
      page: null,
      section: sec.heading,
      selector,
      ...(collectDeclarations
        ? {
            labelSelector,
            htmlValueAnchor: { lineIndex: sec.lines.length - 1, column },
          }
        : {}),
    });
  };

  const visitElement = (el: HTMLElement) => {
    const tag = (el.tagName ?? "").toUpperCase();

    if (HEADING_TAGS.has(tag) || customHeadingSet.has(el)) {
      if (originalAnchors && originalAnchors.selectorFor(el) === undefined)
        return;
      const title = normalizeLine(el.text);
      if (!title) return;
      const level = HEADING_TAGS.has(tag)
        ? Number.parseInt(tag.slice(1), 10)
        : 2;
      while (
        headingStack.length > 0 &&
        (headingStack[headingStack.length - 1]?.level ?? 0) >= level
      ) {
        headingStack.pop();
      }
      headingStack.push({ level, title });
      ensureSection(
        title,
        selectorFor(el),
        headingStack.map((h) => h.title),
      );
      return;
    }

    if (tag === "DL") {
      const sec = getOrCreateDefaultSection(selectorFor(el));
      const processDlItems = (container: HTMLElement, isGroupDiv: boolean) => {
        let pendingTerm: string | null = null;
        let termSelector: string | null = null;
        let sawDd = false;
        const looseLines: string[] = [];

        // Some HTML5 <dl><div> wrappers (e.g. Drupal) place the value as bare text after <dt> without <dd>.
        const flushLoose = () => {
          if (isGroupDiv && pendingTerm && !sawDd && looseLines.length > 0) {
            const val = looseLines.join("\n").trim();
            if (val) {
              sec.lines.push(`${pendingTerm}: ${val}`);
              addPair(
                sec,
                pendingTerm,
                val,
                selectorFor(container),
                pendingTerm.length + 2,
                termSelector,
              );
            }
          }
          looseLines.length = 0;
        };

        for (const child of container.childNodes) {
          if (child.nodeType === NodeType.TEXT_NODE) {
            const cleaned = normalizeLine(child.text);
            if (cleaned && pendingTerm && isGroupDiv && !sawDd) {
              looseLines.push(cleaned);
            }
            continue;
          }
          if (child.nodeType !== NodeType.ELEMENT_NODE) continue;
          const childEl = child as HTMLElement;
          const childTag = childEl.tagName.toUpperCase();
          if (childTag === "DIV") {
            flushLoose();
            processDlItems(childEl, true);
            pendingTerm = null;
            termSelector = null;
            sawDd = false;
            continue;
          }
          if (childTag === "DT") {
            flushLoose();
            pendingTerm = normalizePiiLabel(normalizeLine(childEl.text));
            termSelector = originalSelector?.(childEl) ?? null;
            sawDd = false;
          } else if (childTag === "DD") {
            sawDd = true;
            looseLines.length = 0;
            const valLines = extractInlineLinesFromElement(
              childEl,
              profile.excludeLinePatterns,
            );
            const val = valLines.join("\n").trim();
            const sel = selectorFor(childEl);
            if (pendingTerm && val) {
              sec.lines.push(`${pendingTerm}: ${val}`);
              addPair(
                sec,
                pendingTerm,
                val,
                sel,
                pendingTerm.length + 2,
                termSelector,
              );
            } else {
              for (const line of valLines) {
                addLine(sec, line, sel);
              }
            }
          } else if (isGroupDiv && pendingTerm && !sawDd) {
            const extraLines = extractInlineLinesFromElement(
              childEl,
              profile.excludeLinePatterns,
            );
            looseLines.push(...extraLines);
          }
        }

        flushLoose();
      };

      processDlItems(el, false);
      return;
    }

    if (tag === "TABLE" && !customHeadingAncestors.has(el)) {
      const sec = getOrCreateDefaultSection(selectorFor(el));
      const rows = tableRows(el);
      const tableHasHeaderTag = rows.some((r) =>
        rowCells(r).some((c) => c.tagName === "TH"),
      );
      for (const row of rows) {
        const cells = readRowCells(row, profile.excludeLinePatterns);
        if (cells.length === 0) continue;
        const cellTexts = cells.map(({ text }) => text);
        const sel = selectorFor(row);
        const line = formatRow(cellTexts);
        if (shouldExcludeLine(line, profile.excludeLinePatterns)) continue;
        sec.lines.push(line);
        let nextCellOffset = 0;
        const cellOffsets = cells.map(({ text }, index) => {
          const offset = nextCellOffset;
          nextCellOffset +=
            cells.length === 2 && index === 0
              ? normalizePiiLabel(text).length + 2
              : text.length + 3;
          return offset;
        });
        const valueSelector = (node: HTMLElement) =>
          collectDeclarations ? selectorFor(node) : sel;
        if (cellTexts.length === 2) {
          const [label, value] = cells;
          if (label && value)
            addPair(
              sec,
              normalizePiiLabel(label.text),
              value.text,
              valueSelector(value.node),
              cellOffsets[1] ?? -1,
              valueSelector(label.node),
            );
        } else if (
          !tableHasHeaderTag &&
          cellTexts.length >= 4 &&
          cellTexts.length % 2 === 0
        ) {
          for (let i = 0; i < cellTexts.length; i += 2) {
            const rawLabel = cellTexts[i] ?? "";
            const label = cells[i];
            const value = cells[i + 1];
            if (
              rawLabel &&
              label &&
              value &&
              rawLabel.length <= 60 &&
              !rawLabel.includes("\n")
            ) {
              addPair(
                sec,
                normalizePiiLabel(rawLabel),
                value.text,
                valueSelector(value.node),
                cellOffsets[i + 1] ?? -1,
                valueSelector(label.node),
              );
            }
          }
        }

        // Also extract single-header labeled cells (e.g. <td><div class="row_header">Period</div><div>Semester 1</div></td>).
        for (const [index, cell] of cells.entries()) {
          const { node: cellNode, lines: cellLines } = cell;
          const headers = cellNode.querySelectorAll(".row_header");
          if (headers.length !== 1) continue;
          const headerEl = headers[0];
          if (!headerEl) continue;
          const headerText = normalizePiiLabel(normalizeLine(headerEl.text));
          if (!headerText || headerText.length > 80) continue;
          if (cellLines.length < 2) continue;
          const headerIdx = cellLines.findIndex(
            (l) => normalizePiiLabel(l) === headerText,
          );
          if (headerIdx === -1) continue;
          const val = cellLines
            .slice(headerIdx + 1)
            .join("\n")
            .trim();
          if (val) {
            const headerEnd = cellLines
              .slice(0, headerIdx + 1)
              .join("\n").length;
            const valueStart = cell.text.indexOf(val, headerEnd + 1);
            const cellOffset = cellOffsets[index];
            const column =
              valueStart >= 0 && cellOffset !== undefined
                ? cellOffset + valueStart
                : -1;
            addPair(
              sec,
              headerText,
              val,
              selectorFor(cellNode),
              column,
              selectorFor(headerEl),
            );
          }
        }
      }
      return;
    }

    // Leaf text blocks (p, li, pre, blockquote) or containers without nested headings/tables/dls.
    const hasStructuredDescendants =
      customHeadingAncestors.has(el) ||
      el.querySelector("h1, h2, h3, h4, h5, h6, table, dl") !== null;

    if (!hasStructuredDescendants && BLOCK_TAGS.has(tag)) {
      const sel = selectorFor(el);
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
          const sel = selectorFor(el);
          const sec = getOrCreateDefaultSection(sel);
          addLine(sec, cleaned, sel);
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
      ...(droppedNames.ambiguous ? { ambiguousNameBoundary: true } : {}),
    },
    querySelectorAll: (
      selector: string | GuardedHtmlSelector,
    ): SelectorMatch[] => {
      const matches: SelectorMatch[] = [];
      const css = typeof selector === "string" ? selector : selector.css;
      for (const node of scopedRoot.querySelectorAll(css)) {
        let anchor: string | null;
        if (typeof selector === "string") {
          const path = locateElement(node);
          if (originalAnchors && path === undefined) continue;
          anchor = path ?? null;
        } else {
          const original = anchors.get(selector)?.get(node);
          if (!original || !selector.accepts(node)) continue;
          // An identical heading before a removed one cannot stand in for it.
          anchor =
            selector.citePreviousHeading &&
            original.target !== node.previousElementSibling
              ? null
              : original.path;
        }
        // A missing CSS path must not demote a validated course title to
        // an unrelated heading when the profile preserves text evidence.
        if (!anchor && !profile.originalHtmlAnchors) continue;
        const lines = extractInlineLinesFromElement(
          node,
          profile.excludeLinePatterns,
        );
        const text = lines.join("\n").trim();
        if (!text) continue;
        matches.push({
          text,
          selector: anchor,
          section: null,
        });
      }
      return matches;
    },
  };
}
