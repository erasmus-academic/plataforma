import type { HTMLElement } from "node-html-parser";

/** Index element positions before any DOM mutation. The path starts at the parser root. */
export function originalHtmlSelectors(root: HTMLElement) {
  const positions = new WeakMap<
    HTMLElement,
    { parent: HTMLElement; index: number }
  >();
  const indexChildren = (parent: HTMLElement) => {
    parent.children.forEach((element, index) => {
      positions.set(element, { parent, index: index + 1 });
      indexChildren(element);
    });
  };
  indexChildren(root);

  return (element: HTMLElement): string | null => {
    const path: string[] = [];
    let node = element;
    while (node !== root) {
      const position = positions.get(node);
      if (!position) return null;
      path.push(`:nth-child(${position.index})`);
      node = position.parent;
    }
    return path.length > 0 ? [":root", ...path.reverse()].join(" > ") : null;
  };
}
