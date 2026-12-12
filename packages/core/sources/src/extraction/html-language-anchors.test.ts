import { describe, expect, it } from "vitest";
import { extractDocument } from "./extractor.ts";
import type { ConnectorExtractionProfile } from "./types.ts";

const profile: ConnectorExtractionProfile = {
  profileId: "fictional-html",
  version: "1.0.0",
  format: "html",
  fields: {
    languages: [{ labelPattern: /^Medium$/, sectionHeadingPattern: /^Media$/ }],
  },
  criticalFields: [],
};

function extract(html: string, options: Partial<ConnectorExtractionProfile>) {
  return extractDocument(
    { bytes: Buffer.from(`<html><body>${html}</body></html>`) },
    { ...profile, ...options },
  );
}

function citation(
  text: string,
  section: string | null,
  selector: string,
  startOffset = 0,
) {
  const endOffset = startOffset + text.length;
  return {
    text,
    locator: { page: null, section, selector, startOffset, endOffset },
  };
}

describe("optional HTML language selection", () => {
  it("keeps distinct term and value anchors at the sanitized occurrence", async () => {
    const result = await extract(
      `<h1>Overview</h1><p>Lumen</p><p>sample@example.test</p>
       <dl><dt>Medium</dt><dd>Lumen</dd></dl>`,
      {
        selectHtmlLanguageDeclarations: ({ sections }, anchors) => {
          const [section] = sections;
          expect(section?.text).toBe("Lumen\nMedium: Lumen");
          const pair = section?.pairs.find(({ label }) => label === "Medium");
          if (!section || !pair) throw new Error("Missing medium pair");

          const labelSelector = "body > :nth-child(4) > :nth-child(1)";
          const valueSelector = "body > :nth-child(4) > :nth-child(2)";
          const labelOffset = "Lumen\n".length;
          const valueOffset = labelOffset + "Medium: ".length;
          expect(pair).toMatchObject({
            labelSelector,
            selector: valueSelector,
            value: "Lumen",
            valueOffset,
          });
          expect(anchors.get(section)?.blocks.get(valueOffset)?.selector).toBe(
            valueSelector,
          );
          const { heading } = section;
          const term = citation(
            pair.label,
            heading,
            labelSelector,
            labelOffset,
          );
          const value = citation(
            pair.value,
            heading,
            valueSelector,
            valueOffset,
          );
          return [{ ...term, value: null }, value];
        },
      },
    );
    expect(result.pii.breakdown.emails).toBe(1);
    expect(result.fields.languages).toEqual(["Lumen"]);
    const quotes = result.fragments.map(({ text }) => text);
    expect(quotes).toEqual(["Medium", "Lumen"]);
    const sectionText = result.document.sections[0]?.text;
    for (const {
      text,
      locator: { startOffset, endOffset },
    } of result.fragments) {
      expect(sectionText?.slice(startOffset, endOffset)).toBe(text);
    }
  });

  it("shares each group only between its own label and value during selection", async () => {
    const result = await extract(
      `<h1>Media</h1><table><tbody><tr><th>Studio</th><td>Lumen</td></tr>
       <tr><th>Lab</th><td>Lumen</td></tr></tbody></table>`,
      {
        selectHtmlLanguageDeclarations: ({ sections }, anchors) => {
          const [section] = sections;
          if (!section) throw new Error("Missing media section");
          expect(section.text).toBe("Studio\nLumen\nLab\nLumen");
          const blocks = anchors.get(section)?.blocks;
          const studioGroup = blocks?.get(0)?.labeledGroup;
          const labGroup = blocks?.get("Studio\nLumen\n".length)?.labeledGroup;
          const studioValue = blocks?.get("Studio\n".length);
          const labValue = blocks?.get("Studio\nLumen\nLab\n".length);
          expect(studioGroup).toBeDefined();
          expect(labGroup).toBeDefined();
          expect(studioGroup).not.toBe(labGroup);
          expect(studioValue).toMatchObject({
            selector:
              "body > :nth-child(2) > :nth-child(1) > :nth-child(1) > :nth-child(2)",
            labeled: true,
          });
          expect(studioValue?.labeledGroup).toBe(studioGroup);
          expect(labValue?.labeledGroup).toBe(labGroup);
          return [];
        },
      },
    );
    expect(JSON.stringify(result)).not.toMatch(
      /"(?:labeled(?:Group)?|htmlValueAnchor|htmlTextAnchors)":/,
    );
    expect(result.fragments).toEqual([]);
  });

  it("withholds a contact value linked through an alias and a public header", async () => {
    const result = await extract(
      `<h1>Overview</h1><table>
       <thead><tr><th id="public">Medium</th><th>Entry</th></tr></thead>
       <tbody><tr><th scope="row" id="contact">Contact detail</th><td></td></tr>
       <tr><th id="alias" headers="contact">Alias</th>
       <td headers="alias public">HiddenParcel</td></tr>
       <tr><th scope="row">Medium</th><td headers="public">Lumen</td></tr></tbody>
       </table>`,
      {
        pii: { tableColumnPatterns: [/^Contact detail$/] },
        includeSectionFragments: true,
        selectHtmlLanguageDeclarations: (document) => {
          expect(JSON.stringify(document)).not.toContain("HiddenParcel");
          expect(document.sections[0]?.pairs).toContainEqual(
            expect.objectContaining({ label: "Medium", value: "Lumen" }),
          );
          return [];
        },
      },
    );
    expect(result.pii.breakdown.tableColumns).toBeGreaterThan(0);
    expect(JSON.stringify(result)).not.toContain("HiddenParcel");
  });

  it.each(["unlocatable_evidence", "unstructured_language"] as const)(
    "requires review for %s with language optional",
    async (reason) => {
      const text = "Medium varies by workshop";
      const unstructured = reason === "unstructured_language";
      const declaration = unstructured
        ? { ...citation(text, "Media", "body > :nth-child(2)"), reason }
        : { text, locator: null };
      const result = await extract(`<h1>Media</h1><p>${text}</p>`, {
        selectHtmlLanguageDeclarations: () => [declaration],
      });
      expect(result.fields.languages).toEqual([]);
      expect(result.qualityReport).toMatchObject({
        needsReview: true,
        reasons: [`doubtful:languages:${reason}`],
      });
      const quotes = result.fragments.map((quote) => quote.text);
      expect(quotes).toEqual(unstructured ? [text] : []);
    },
  );

  it.each([false, true])(
    "keeps ordinary extraction with collectLanguageEvidence=%s and no selector callback",
    async (collectLanguageEvidence) => {
      const result = await extract("<dl><dt>Medium</dt><dd>Lumen</dd></dl>", {
        collectLanguageEvidence,
      });
      expect(result.fields.languages).toEqual(["Lumen"]);
      expect(result.fragments).toMatchObject([
        { field: "languages", text: "Lumen" },
      ]);
      expect(result.qualityReport.needsReview).toBe(false);
    },
  );
});
