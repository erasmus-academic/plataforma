import { containsForbiddenAcademicStatusTerm } from "@ea/mobility";
import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import es from "../../../messages/es.json";

vi.mock("next-intl", () => ({
  useTranslations: (namespace: keyof typeof es) => {
    const entries = es[namespace] as Record<string, string>;
    return (key: string, values?: Record<string, string>) => {
      const template = entries[key] ?? key;
      if (!values) return template;
      return Object.entries(values).reduce(
        (acc, [name, val]) => acc.replaceAll(`{${name}}`, val),
        template,
      );
    };
  },
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: ReactNode;
    [key: string]: unknown;
  }) => createElement("a", { href, ...props }, children),
}));

import StudentError from "./error.tsx";

function findButton(
  node: ReactNode,
): { onClick?: () => void; type?: string } | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findButton(child);
      if (found) return found;
    }
    return null;
  }
  if (
    isValidElement<{
      children?: ReactNode;
      onClick?: () => void;
      type?: string;
    }>(node)
  ) {
    if (node.type === "button") {
      return { onClick: node.props.onClick, type: node.props.type };
    }
    return findButton(node.props.children);
  }
  return null;
}

describe("StudentError copy and retry boundary", () => {
  it("uses Spanish copy with zero forbidden academic endorsement terms", () => {
    for (const [key, value] of Object.entries(es.StudentError)) {
      expect(
        containsForbiddenAcademicStatusTerm(value),
        `StudentError.${key} must not contain forbidden academic terms`,
      ).toBe(false);
    }
    expect(es.StudentError.title).toBe("No se ha podido cargar esta página");
    expect(es.StudentError.retry).toBe("Reintentar");
    expect(es.StudentError.home).toBe("Volver al inicio");
  });

  it("renders the alert, digest code, home link, and invokes retry() without leaking error messages", () => {
    const retry = vi.fn();
    const error = Object.assign(
      new Error("Connection terminated for student@example.test"),
      { digest: "3456789012" },
    );

    const tree = StudentError({ error, retry });
    const html = renderToStaticMarkup(tree);

    expect(html).toContain('role="alert"');
    expect(html).toContain("No se ha podido cargar esta página");
    expect(html).toContain("Reintentar");
    expect(html).toContain("Volver al inicio");
    expect(html).toContain('href="/estudiante"');
    expect(html).toContain("Código del error: 3456789012");

    // Never expose raw error messages or personal data in the UI.
    expect(html).not.toContain("Connection terminated");
    expect(html).not.toContain("student@example.test");

    const button = findButton(tree);
    expect(button?.type).toBe("button");
    expect(typeof button?.onClick).toBe("function");
    button?.onClick?.();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("omits the error code when digest is absent or blank and never renders non-Error values", () => {
    const retry = vi.fn();

    const withoutDigestHtml = renderToStaticMarkup(
      StudentError({ error: new Error("sensitive stack details"), retry }),
    );
    expect(withoutDigestHtml).not.toContain("Código del error:");
    expect(withoutDigestHtml).not.toContain("sensitive stack details");

    const blankDigest = Object.assign(new Error("sensitive"), {
      digest: "   ",
    });
    const blankDigestHtml = renderToStaticMarkup(
      StudentError({ error: blankDigest, retry }),
    );
    expect(blankDigestHtml).not.toContain("Código del error:");

    const nonErrorHtml = renderToStaticMarkup(
      StudentError({ error: "raw student@example.test failure", retry }),
    );
    expect(nonErrorHtml).not.toContain("Código del error:");
    expect(nonErrorHtml).not.toContain("student@example.test");
  });
});
