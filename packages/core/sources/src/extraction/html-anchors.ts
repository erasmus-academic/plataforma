import type { HTMLElement } from "node-html-parser";
import { type DefaultTreeAdapterTypes, parse } from "parse5";

type Position = {
  tag: string;
  ordinal: number;
  parent: Position | null;
};

/**
 * The extraction tree is edited to remove private sections. Correlate opening
 * tags by UTF-16 offset in the same decoded input, using browser tree construction
 * for positions (including implied bodies, table sections and closed paragraphs).
 * Keep only structural information. No source attributes reach the locator.
 */
export function originalHtmlSelectors(html: string, maxDepth: number) {
  const inert = indexHtmlSelectors(html, maxDepth, false);
  if (!/<noscript\b/i.test(html)) return inert;

  // Browsers parse the contents of NOSCRIPT differently depending on their
  // scripting flag. Never point to an unrelated sibling in one of the trees.
  const active = indexHtmlSelectors(html, maxDepth, true);
  return (node: HTMLElement) => {
    const path = inert(node);
    return path && path === active(node) ? path : null;
  };
}

function indexHtmlSelectors(
  html: string,
  maxDepth: number,
  scriptingEnabled: boolean,
) {
  const document = parse(html, {
    sourceCodeLocationInfo: true,
    scriptingEnabled,
  });
  const element = document.childNodes.find(
    (node) => "tagName" in node && node.tagName === "html",
  );
  const body =
    element && "tagName" in element
      ? element.childNodes.find(
          (node) => "tagName" in node && node.tagName === "body",
        )
      : null;
  const byOffset = new Map<number, Position | null>();
  const index = (
    container: DefaultTreeAdapterTypes.Element,
    parent: Position | null,
    depth: number,
  ) => {
    if (depth > maxDepth) return;
    let ordinal = 0;
    for (const child of container.childNodes) {
      if (!("tagName" in child)) continue;
      const position = { tag: child.tagName, ordinal: ++ordinal, parent };
      const offset = child.sourceCodeLocation?.startTag?.startOffset;
      if (offset !== undefined) {
        // A formatting element can be reconstructed more than once.
        byOffset.set(offset, byOffset.has(offset) ? null : position);
      }
      index(child, position, depth + 1);
    }
  };
  if (body && "tagName" in body) index(body, null, 1);

  return (node: HTMLElement): string | null => {
    let current = byOffset.get(node.range[0]);
    if (!current || current.tag !== node.tagName?.toLowerCase()) return null;
    const steps: string[] = [];
    while (current) {
      steps.push(`:nth-child(${current.ordinal})`);
      current = current.parent;
    }
    return ["body", ...steps.reverse()].join(" > ");
  };
}
