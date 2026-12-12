import type { HTMLElement } from "node-html-parser";
import { type DefaultTreeAdapterTypes, html, parse } from "parse5";

type Position = {
  ordinal: number;
  parent: Position | null;
};

type OriginalPosition = { tag: string; position: Position | null };
type SourceRange = {
  start: number;
  end: number;
  unclosed: DefaultTreeAdapterTypes.Element | null;
};

const LITERAL_TEXT_TAGS = new Set([
  "iframe",
  "noembed",
  "noframes",
  "plaintext",
  "script",
  "style",
  "textarea",
  "title",
  "xmp",
]);

/**
 * The extraction tree is edited to remove private sections. Correlate opening
 * tags by UTF-16 offset in the same decoded input, using browser tree construction
 * for positions (including implied bodies, table sections and closed paragraphs).
 * Keep only structural information. No source attributes reach the locator.
 */
export function originalHtmlSelectors(
  source: string,
  maxDepth: number,
  omitLiteralText = false,
) {
  const inert = parse(source, {
    sourceCodeLocationInfo: true,
    scriptingEnabled: false,
  });
  const inertSelector = indexHtmlSelectors(inert, maxDepth, omitLiteralText);
  const active = /<noscript\b/i.test(source)
    ? parse(source, { sourceCodeLocationInfo: true, scriptingEnabled: true })
    : null;
  const activeSelector =
    active && indexHtmlSelectors(active, maxDepth, omitLiteralText);

  // Distinguish an absent element (undefined) from an uncertain path (null).
  // NOSCRIPT can alter the structure, so both modes must agree on a path.
  const selectorFor = (node: HTMLElement): string | null | undefined => {
    const path = inertSelector(node);
    if (!activeSelector) return path;
    const other = activeSelector(node);
    return path === other ? path : null;
  };

  return {
    selectorFor,
    extractionSource: omitLiteralText
      ? maskLiteralText(source, inert, active)
      : source,
  };
}

function indexHtmlSelectors(
  document: DefaultTreeAdapterTypes.Document,
  maxDepth: number,
  preserveUnlocatable: boolean,
) {
  const element = document.childNodes.find(
    (node) => "tagName" in node && node.tagName === "html",
  );
  const body =
    element && "tagName" in element
      ? element.childNodes.find(
          (node) => "tagName" in node && node.tagName === "body",
        )
      : null;
  const byOffset = new Map<number, OriginalPosition>();
  const pending: {
    container: DefaultTreeAdapterTypes.Element;
    parent: Position | null;
    depth: number;
  }[] = [];
  if (body && "tagName" in body) {
    pending.push({ container: body, parent: null, depth: 1 });
  }
  for (let entry = pending.pop(); entry; entry = pending.pop()) {
    const { container, parent, depth } = entry;
    let ordinal = 0;
    for (const child of container.childNodes) {
      if (!("tagName" in child)) continue;
      ordinal++;
      const position = depth <= maxDepth ? { ordinal, parent } : null;
      const offset = child.sourceCodeLocation?.startTag?.startOffset;
      if (offset !== undefined) {
        // A formatting element can be reconstructed more than once.
        byOffset.set(offset, {
          tag: child.tagName,
          position: byOffset.has(offset) ? null : position,
        });
      }
      if (depth < maxDepth || preserveUnlocatable) {
        pending.push({ container: child, parent: position, depth: depth + 1 });
      }
    }
  }

  return (node: HTMLElement): string | null | undefined => {
    const match = byOffset.get(node.range[0]);
    if (!match || match.tag !== node.tagName?.toLowerCase()) return undefined;
    let current = match.position;
    if (!current) return null;
    const steps: string[] = [];
    while (current) {
      steps.push(`:nth-child(${current.ordinal})`);
      current = current.parent;
    }
    return ["body", ...steps.reverse()].join(" > ");
  };
}

function literalTextRanges(document: DefaultTreeAdapterTypes.Document) {
  const ranges: SourceRange[] = [];
  const pending = [...document.childNodes];
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (!("tagName" in node)) continue;
    if (
      node.namespaceURI === html.NS.HTML &&
      LITERAL_TEXT_TAGS.has(node.tagName)
    ) {
      const location = node.sourceCodeLocation;
      if (location?.startTag) {
        ranges.push({
          start: location.startTag.endOffset,
          end: location.endTag?.startOffset ?? location.endOffset,
          unclosed: location.endTag ? null : node,
        });
      }
    }
    for (const child of node.childNodes) pending.push(child);
  }
  return ranges;
}

function maskLiteralText(
  source: string,
  inert: DefaultTreeAdapterTypes.Document,
  active: DefaultTreeAdapterTypes.Document | null,
): string {
  const activeEnds =
    active &&
    new Map(literalTextRanges(active).map(({ start, end }) => [start, end]));
  const ranges = literalTextRanges(inert).sort((a, b) => a.start - b.start);
  let cursor = 0;
  const parts: string[] = [];
  // Keep UTF-16 offsets aligned. Literal text must never create headings or
  // label/value pairs in the extraction tree, even before redaction.
  for (const { start, end, unclosed } of ranges) {
    if (start >= end || (activeEnds && activeEnds.get(start) !== end)) continue;
    parts.push(source.slice(cursor, start), " ".repeat(end - start));
    cursor = end;
    if (end === source.length && unclosed) {
      // The extraction parser can drop unclosed ancestors. Close the elements
      // HTML5 kept at EOF so an earlier heading stays in its original panel.
      let node: DefaultTreeAdapterTypes.ParentNode | null = unclosed;
      while (node && "tagName" in node) {
        const opening = node.sourceCodeLocation?.startTag;
        if (opening) {
          const tagStart = opening.startOffset + 1;
          const spelling = source.slice(
            tagStart,
            tagStart + node.tagName.length,
          );
          parts.push(`</${spelling}>`);
        }
        node = node.parentNode;
      }
    }
  }
  parts.push(source.slice(cursor));
  return parts.join("");
}
