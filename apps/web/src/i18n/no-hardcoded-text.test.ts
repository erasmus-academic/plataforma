import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseSync } from "@swc/core";
import { describe, expect, it } from "vitest";
import messages from "../../messages/es.json";

/**
 * Guard for ADR-016: no visible text is written in a component. Everything a
 * user can read or hear comes from messages/es.json through next-intl.
 */

const SRC = join(import.meta.dirname, "..");
// Attributes read out by screen readers or shown as tooltips.
const TEXT_ATTRIBUTES = new Set([
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "alt",
  "title",
  "placeholder",
]);
const HAS_LETTER = /\p{L}/u;

type Node = { type?: string; [key: string]: unknown };

function walk(node: unknown, visit: (node: Node) => void): void {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
  } else if (node && typeof node === "object") {
    visit(node as Node);
    for (const value of Object.values(node)) walk(value, visit);
  }
}

/** Returns the hard-coded texts found in a TSX source. */
export function findHardcodedText(source: string): string[] {
  const module = parseSync(source, { syntax: "typescript", tsx: true });
  const found: string[] = [];
  walk(module, (node) => {
    if (node.type === "JSXText") {
      const text = String(node.value).trim();
      if (HAS_LETTER.test(text)) found.push(text);
    }
    if (node.type === "JSXAttribute") {
      const name = (node.name as Node | undefined)?.value;
      const value = node.value as Node | null;
      if (
        typeof name === "string" &&
        TEXT_ATTRIBUTES.has(name) &&
        value?.type === "StringLiteral" &&
        HAS_LETTER.test(String(value.value))
      ) {
        found.push(`${name}="${String(value.value)}"`);
      }
    }
    if (node.type === "JSXExpressionContainer") {
      const expression = node.expression as Node | undefined;
      if (
        expression?.type === "StringLiteral" &&
        HAS_LETTER.test(String(expression.value))
      ) {
        found.push(String(expression.value));
      }
    }
  });
  return found;
}

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".tsx"))
    .map((entry) => join(entry.parentPath, entry.name));
}

describe("interface texts", () => {
  it("the guard detects text written in a component", () => {
    expect(
      findHardcodedText(
        'const a = <p aria-label="Cerrar" className="x">Hola {"mundo"} {t("ok")}</p>;',
      ),
    ).toEqual(['aria-label="Cerrar"', "Hola", "mundo"]);
  });

  it("no component has visible text outside messages/es.json", () => {
    const offenders = tsxFiles(SRC).flatMap((file) =>
      findHardcodedText(readFileSync(file, "utf8")).map(
        (text) => `${relative(SRC, file)}: ${text}`,
      ),
    );
    expect(offenders).toEqual([]);
  });

  it("every message is a non-empty string", () => {
    const empty: string[] = [];
    for (const [namespace, entries] of Object.entries(messages)) {
      for (const [key, value] of Object.entries(entries)) {
        if (typeof value !== "string" || value.trim() === "") {
          empty.push(`${namespace}.${key}`);
        }
      }
    }
    expect(empty).toEqual([]);
  });
});
