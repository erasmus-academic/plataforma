import { describe, expect, it } from "vitest";
import { extractDocument } from "../../extraction/extractor.ts";
import type { ExtractionOutput } from "../../extraction/types.ts";
import { bergenExtractionProfile } from "./bergen.ts";
import { aghConnector, aghExtractionProfile } from "./sylabus-pl.ts";

const htmlInput = (html: string) => ({
  bytes: new TextEncoder().encode(`<main>${html}</main>`),
  contentType: "text/html; charset=utf-8",
});

const bergenGuide = (declarations: string) =>
  htmlInput(`
    <h1>Synthetic guide</h1>
    <dl><dt>Course code</dt><dd>SYN01</dd><dt>ECTS credits</dt><dd>4</dd></dl>
    ${declarations}
    <h2>Objectives and Content</h2><p>Compare search algorithms.</p>
  `);

function evidenceFor(
  extraction: ExtractionOutput,
  field: "period" | "languages",
) {
  return extraction.fragments
    .filter((fragment) => fragment.field === field)
    .map(({ text, locator }) => {
      const { section, selector, startOffset, endOffset } = locator;
      expect(locator.page).toBeNull();
      const body = extraction.document.sections.find(
        ({ heading }) => heading === section,
      )?.text;
      expect(body?.slice(startOffset, endOffset)).toBe(text);
      return { text, section, selector };
    });
}

describe("Bergen field evidence", () => {
  it("keeps a requested language in review with a literal citation", async () => {
    const extraction = await extractDocument(
      bergenGuide(`
        <dl><dt>Teaching language</dt><dd id="language">English, Norwegian if requested</dd></dl>
      `),
      bergenExtractionProfile,
    );

    expect(extraction.extractorVersion).toContain("bergen-uib-html@1.3.0");
    expect(extraction.fields.languages).toEqual([]);
    expect(extraction.qualityReport.needsReview).toBe(true);
    expect(extraction.qualityReport.reasons).toEqual([
      "doubtful:languages:conditional_language",
    ]);
    expect(evidenceFor(extraction, "languages")).toEqual([
      {
        text: "English, Norwegian if requested",
        section: "Synthetic guide",
        selector: "dd#language",
      },
    ]);
  });

  it.each([
    ["Irregular. Autumn if enough students register.", true],
    ["Spring", false],
  ])(
    "retains both semester declarations when the section says %s",
    async (instruction, conditional) => {
      const extraction = await extractDocument(
        bergenGuide(`
        <dl><dt>Teaching semesters</dt><dd id="summary">Autumn</dd></dl>
        <h2 id="instruction">Semester of Instruction</h2><p>${instruction}</p>
      `),
        bergenExtractionProfile,
      );

      expect(extraction.fields.period).toBeNull();
      expect(extraction.qualityReport.needsReview).toBe(true);
      expect(extraction.qualityReport.reasons).toEqual([
        "doubtful:period:conflicting_values",
        ...(conditional ? ["doubtful:period:conditional_period"] : []),
      ]);
      expect(evidenceFor(extraction, "period")).toEqual([
        { text: "Autumn", section: "Synthetic guide", selector: "dd#summary" },
        {
          text: instruction,
          section: "Semester of Instruction",
          selector: "h2#instruction",
        },
      ]);
    },
  );

  it("keeps agreeing semesters and unconditional languages as declared", async () => {
    const extraction = await extractDocument(
      bergenGuide(`
        <dl>
          <dt>Teaching semesters</dt><dd id="summary">Autumn</dd>
          <dt>Teaching language</dt><dd>English, Norwegian</dd>
        </dl>
        <h2 id="instruction">Semester of Instruction</h2><p>autumn</p>
        <h2>Assessment Semester</h2><p>Spring</p>
      `),
      bergenExtractionProfile,
    );

    expect(extraction.fields.period).toBe("Autumn");
    expect(extraction.fields.languages).toEqual(["English", "Norwegian"]);
    expect(extraction.qualityReport.needsReview).toBe(false);
    expect(evidenceFor(extraction, "period")).toEqual([
      { text: "Autumn", section: "Synthetic guide", selector: "dd#summary" },
      {
        text: "autumn",
        section: "Semester of Instruction",
        selector: "h2#instruction",
      },
    ]);
  });

  it("locates each semester claim inside its own labeled value", async () => {
    const extraction = await extractDocument(
      bergenGuide(`
        <dl>
          <dt>Teaching semesters</dt><dd id="summary">Autumn if scheduled</dd>
          <dt>Semester of Instruction</dt><dd id="instruction">Autumn</dd>
        </dl>
      `),
      bergenExtractionProfile,
    );

    expect(extraction.fields.period).toBeNull();
    expect(extraction.qualityReport.reasons).toContain(
      "doubtful:period:conflicting_values",
    );
    const instruction = extraction.fragments.find(
      ({ locator }) => locator.selector === "dd#instruction",
    );
    const section = extraction.document.sections.find(
      ({ heading }) => heading === "Synthetic guide",
    );
    const declaration = "Semester of Instruction: Autumn";
    expect(instruction?.locator.startOffset).toBe(
      (section?.text.indexOf(declaration) ?? -1) +
        declaration.indexOf("Autumn"),
    );
  });

  it("withholds a conditional semester even without a summary declaration", async () => {
    const extraction = await extractDocument(
      bergenGuide(`
        <h2 id="instruction">Semester of Instruction</h2><p>Spring if scheduled.</p>
      `),
      bergenExtractionProfile,
    );

    expect(extraction.fields.period).toBeNull();
    expect(extraction.qualityReport.needsReview).toBe(true);
    expect(extraction.qualityReport.reasons).toEqual([
      "doubtful:period:conditional_period",
    ]);
    expect(evidenceFor(extraction, "period")).toEqual([
      {
        text: "Spring if scheduled.",
        section: "Semester of Instruction",
        selector: "h2#instruction",
      },
    ]);
  });

  it("does not infer a teaching semester from the URL or assessment period", async () => {
    const extraction = await extractDocument(
      {
        ...bergenGuide("<h2>Assessment Semester</h2><p>Spring</p>"),
        sourceUrl: "https://university.test/courses/syn01?start_semester=2027V",
      },
      bergenExtractionProfile,
    );

    expect(extraction.fields.period).toBeNull();
    expect(extraction.qualityReport.missingFields).toContain("period");
    expect(evidenceFor(extraction, "period")).toEqual([]);
  });
});

describe("AGH field evidence", () => {
  it.each(["", "SYNTHETIC STAFF VALUE"])(
    "reads Period after a staff block with lecturer value %j",
    async (lecturer) => {
      const input = htmlInput(`
        <h1>Synthetic guide</h1>
        <div class="head-teachers"><div>Lecturer</div><div>${lecturer}</div></div>
        <table>
          <tr><td id="period"><div class="row_header">Period</div><div>Semester 3</div></td></tr>
          <tr><td>Course coordinator</td><td>SYNTHETIC COORDINATOR VALUE</td></tr>
        </table>
      `);
      const extraction = await extractDocument(input, aghExtractionProfile);
      const normalized = await aghConnector.normalizer.normalize({
        ...input,
        url: "https://university.test/synthetic.html",
      });

      expect(extraction.extractorVersion).toContain("agh-sylabus-html@1.3.0");
      expect(aghConnector.normalizer.version).toBe(
        "agh-sylabus-html-norm@1.3.0",
      );
      expect(extraction.fields.period).toBe("Semester 3");
      expect(evidenceFor(extraction, "period")).toEqual([
        {
          text: "Semester 3",
          section: "Synthetic guide",
          selector: "td#period",
        },
      ]);
      expect(extraction.pii.breakdown.sections).toBeGreaterThan(0);
      expect(normalized).toContain("Period\nSemester 3");
      expect(normalized).not.toMatch(/lecturer|SYNTHETIC .* VALUE/i);
      expect(JSON.stringify(extraction)).not.toMatch(
        /lecturer|SYNTHETIC .* VALUE/i,
      );
    },
  );

  it("leaves Period missing when the table supplies no value", async () => {
    const extraction = await extractDocument(
      htmlInput(`
        <h1>Synthetic guide</h1>
        <div class="head-teachers"><div>Lecturer</div><div></div></div>
        <table><tr><td><div class="row_header">Period</div></td></tr></table>
        <h2>Program content</h2><p>Builds on work from Semester 3.</p>
      `),
      aghExtractionProfile,
    );

    expect(extraction.fields.period).toBeNull();
    expect(extraction.qualityReport.missingFields).toContain("period");
    expect(evidenceFor(extraction, "period")).toEqual([]);
  });
});
