import { describe, expect, it } from "vitest";
import { extractDocument } from "../../extraction/extractor.ts";
import type { ExtractionOutput } from "../../extraction/types.ts";
import { bergenExtractionProfile } from "./bergen.ts";

const extractBergen = (markup: string) =>
  extractDocument(
    {
      bytes: new TextEncoder().encode(`
        <main>
          <h1>Synthetic guide</h1>
          <dl><dt>Course code</dt><dd>SYN01</dd><dt>ECTS credits</dt><dd>4</dd></dl>
          ${markup}
          <h2>Objectives and Content</h2><p>Compare search algorithms.</p>
        </main>
      `),
      contentType: "text/html; charset=utf-8",
    },
    bergenExtractionProfile,
  );

function quoteInSection(
  extraction: ExtractionOutput,
  field: "period" | "languages",
  citation: string,
  anchorAfter: string,
) {
  const fragment = extraction.fragments.find(
    ({ field: name, text }) => name === field && text === citation,
  );
  expect(fragment).toBeDefined();
  const locator = fragment?.locator;
  const section = extraction.document.sections.find(
    ({ heading }) => heading === locator?.section,
  );
  expect(section?.text.slice(locator?.startOffset, locator?.endOffset)).toBe(
    citation,
  );
  const anchor = section?.text.indexOf(anchorAfter) ?? -1;
  expect(anchor).toBeGreaterThanOrEqual(0);
  expect(locator?.startOffset).toBeGreaterThanOrEqual(
    anchor + anchorAfter.length,
  );
  return fragment;
}

describe("Bergen conditional declarations", () => {
  it("keeps the qualified ancestor and its descendant value as separate citations", async () => {
    const qualifier = "Semester of Instruction (if scheduled)";
    const extraction = await extractBergen(`
      <h2 id="synthetic-heading@example.test">${qualifier}</h2>
      <h3>Details</h3>
      <dl><dt>Semester</dt><dd id="synthetic-value@example.test">Spring</dd></dl>
    `);

    expect(extraction.fields.period).toBeNull();
    expect(extraction.qualityReport.reasons).toContain(
      "doubtful:period:conditional_period",
    );
    const condition = extraction.fragments.find(
      ({ field, text }) => field === "period" && text === qualifier,
    );
    const heading = extraction.document.sections.find(
      ({ heading }) => heading === qualifier,
    );
    expect(heading?.selector).toBe("body > :nth-child(1) > :nth-child(3)");
    expect(condition?.locator).toEqual({
      page: null,
      section: null,
      selector: heading?.selector,
      startOffset: 0,
      endOffset: qualifier.length,
    });
    const value = quoteInSection(extraction, "period", "Spring", "Semester:");
    expect(value?.locator.selector).toBe(
      "body > :nth-child(1) > :nth-child(5) > :nth-child(2)",
    );
    expect(JSON.stringify(extraction)).not.toContain("example.test");
  });

  it("keeps a value with a when clause in review and cites it literally", async () => {
    const extraction = await extractBergen(
      "<dl><dt>Teaching semesters</dt><dd>Autumn when scheduled</dd></dl>",
    );
    expect(extraction.fields.period).toBeNull();
    expect(extraction.qualityReport.reasons).toContain(
      "doubtful:period:conditional_period",
    );
    quoteInSection(
      extraction,
      "period",
      "Autumn when scheduled",
      "Teaching semesters:",
    );
  });

  it("retains an on-request language label and the value even when an unqualified label agrees", async () => {
    const label = "Teaching language (on request)";
    const extraction = await extractBergen(`
      <p>Earlier text mentions ${label}.</p>
      <dl>
        <dt>Teaching language</dt><dd>Norwegian</dd>
        <dt id="synthetic-label@example.test">${label}</dt><dd>Norwegian</dd>
      </dl>
    `);

    expect(extraction.fields.languages).toEqual([]);
    expect(extraction.qualityReport.reasons).toContain(
      "doubtful:languages:conditional_language",
    );
    const condition = quoteInSection(
      extraction,
      "languages",
      label,
      "Earlier text mentions Teaching language (on request).",
    );
    const values = extraction.fragments.filter(
      ({ field, text }) => field === "languages" && text === "Norwegian",
    );
    expect(values).toHaveLength(2);
    expect(values[1]?.locator.startOffset).toBe(
      (condition?.locator.endOffset ?? -10) + 2,
    );
    expect(condition?.locator.selector).toBe(
      "body > :nth-child(1) > :nth-child(4) > :nth-child(3)",
    );
    expect(values[1]?.locator.selector).toBe(
      "body > :nth-child(1) > :nth-child(4) > :nth-child(4)",
    );
    expect(JSON.stringify(extraction)).not.toContain("example.test");
  });

  it("cites the qualifying period label independently from its value", async () => {
    const label = "Teaching semesters (if scheduled)";
    const extraction = await extractBergen(`
      <p>Note: ${label} is a field name.</p>
      <dl><dt>${label}</dt><dd>Spring</dd></dl>
    `);
    expect(extraction.fields.period).toBeNull();
    expect(extraction.qualityReport.reasons).toContain(
      "doubtful:period:conditional_period",
    );
    const condition = quoteInSection(
      extraction,
      "period",
      label,
      "is a field name.",
    );
    const value = quoteInSection(extraction, "period", "Spring", `${label}:`);
    expect(condition?.locator.endOffset).toBe(
      (value?.locator.startOffset ?? -10) - 2,
    );
    expect(condition?.locator.selector).toBe(
      "body > :nth-child(1) > :nth-child(4) > :nth-child(1)",
    );
    expect(value?.locator.selector).toBe(
      "body > :nth-child(1) > :nth-child(4) > :nth-child(2)",
    );
  });

  it.each([
    {
      shape: "inline paragraph",
      markup: "<p>Teaching semesters (if scheduled): Spring</p>",
      labelSelector: "body > :nth-child(1) > :nth-child(3)",
      valueSelector: "body > :nth-child(1) > :nth-child(3)",
    },
    {
      shape: "table with implied tbody",
      markup:
        "<table><tr><td>Teaching semesters (if scheduled)</td><td>Spring</td></tr></table>",
      labelSelector:
        "body > :nth-child(1) > :nth-child(3) > :nth-child(1) > :nth-child(1) > :nth-child(1)",
      valueSelector:
        "body > :nth-child(1) > :nth-child(3) > :nth-child(1) > :nth-child(1) > :nth-child(2)",
    },
  ])(
    "anchors the qualifying label and value in a $shape",
    async ({ markup, labelSelector, valueSelector }) => {
      const label = "Teaching semesters (if scheduled)";
      const extraction = await extractBergen(markup);
      const prefix = "ECTS credits: 4";
      const condition = quoteInSection(extraction, "period", label, prefix);
      const value = quoteInSection(extraction, "period", "Spring", `${label}:`);
      expect(extraction.fields.period).toBeNull();
      expect(condition?.locator.selector).toBe(labelSelector);
      expect(value?.locator.selector).toBe(valueSelector);
    },
  );

  it.each(["", ":", "："])(
    "cites the qualifying label in the third of four cells with suffix %j",
    async (suffix) => {
      const label = `Teaching language (on request)${suffix}`;
      const earlier = `Earlier note repeats ${label}`;
      const extraction = await extractBergen(`
        <table><tr>
          <td>Notes</td><td>${earlier}</td>
          <td id="synthetic-label@example.test">${label}</td>
          <td id="synthetic-value@example.test">Norwegian</td>
        </tr></table>
      `);

      expect(extraction.fields.languages).toEqual([]);
      expect(extraction.qualityReport.reasons).toContain(
        "doubtful:languages:conditional_language",
      );
      const condition = quoteInSection(
        extraction,
        "languages",
        label,
        `${earlier} | `,
      );
      const value = quoteInSection(
        extraction,
        "languages",
        "Norwegian",
        `${label} | ${label} | `,
      );
      expect(condition?.locator.endOffset).toBe(
        (value?.locator.startOffset ?? -10) - " | ".length,
      );
      expect(condition?.locator.selector).toBe(
        "body > :nth-child(1) > :nth-child(3) > :nth-child(1) > :nth-child(1) > :nth-child(3)",
      );
      expect(value?.locator.selector).toBe(
        "body > :nth-child(1) > :nth-child(3) > :nth-child(1) > :nth-child(1) > :nth-child(4)",
      );
      expect(JSON.stringify(extraction)).not.toContain("example.test");
    },
  );

  it("does not assign an assessment reservation to the teaching period or language", async () => {
    const extraction = await extractBergen(`
      <dl><dt>Teaching semesters</dt><dd>Spring</dd><dt>Teaching language</dt><dd>English</dd></dl>
      <h2>Assessment Semester (if scheduled)</h2><p>Autumn</p>
    `);
    expect(extraction.fields.period).toBe("Spring");
    expect(extraction.fields.languages).toEqual(["English"]);
    expect(extraction.qualityReport.needsReview).toBe(false);
  });

  it("does not carry a reservation across sibling heading branches", async () => {
    const extraction = await extractBergen(`
      <h2>Semester of Instruction (if scheduled)</h2>
      <h3>Details</h3>
      <h2>Teaching information</h2>
      <h3>Details</h3>
      <dl><dt>Semester</dt><dd>Spring</dd></dl>
    `);
    expect(extraction.fields.period).toBe("Spring");
    expect(extraction.qualityReport.needsReview).toBe(false);
    expect(
      extraction.fragments
        .filter(({ field }) => field === "period")
        .map(({ text }) => text),
    ).toEqual(["Spring"]);
  });
});
