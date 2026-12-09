import { describe, expect, it } from "vitest";
import { extractDocument } from "../../extraction/extractor.ts";
import { buildSyntheticPdf } from "../../extraction/test-pdf.ts";
import { pazmanyExtractionProfile } from "./pazmany.ts";

const first = [
  "SUBJECT NAME: Taller I",
  "SEMESTER: SPRING",
  "SUBJECT CODE: X-SYN-A",
  "ECTS CREDIT VALUE: 3",
  "COURSE DESCRIPTION: Evidencia alfa.",
];
const second = [
  "SUBJECT NAME: Taller II",
  "SEMESTER: SPRING",
  "SUBJECT CODE: X-SYN-B",
  "ECTS CREDIT VALUE: 3",
  "COURSE DESCRIPTION: Evidencia beta.",
];
function extract(pages: string[][]) {
  return extractDocument(
    { bytes: buildSyntheticPdf({ pages }) },
    pazmanyExtractionProfile,
  );
}
describe("private FU-06 course boundaries", () => {
  it.each([
    [
      "repeated code",
      first,
      second.map((l) => l.replace("X-SYN-B", "x-syn-a")),
    ],
    [
      "missing code",
      first.filter((l) => !l.startsWith("SUBJECT CODE")),
      second,
    ],
    ["unmarked second boundary", first, second.slice(1)],
    ["orphan field", ["ECTS CREDIT VALUE: 4", ...first], second],
    ["conflicting credits", first, [...second, "ECTS CREDIT VALUE 4"]],
    [
      "multiple records on one line",
      first,
      second.map((l) => l.replace("X-SYN-B", "X-SYN-B SUBJECT CODE X-SYN-C")),
    ],
  ] as const)("withholds all cards for %s", async (_reason, a, b) => {
    const output = await extract([[...a, ...b]]);
    expect(output.privateCourseCards).toEqual([]);
    expect(output.qualityReport.privateCourseCatalogue).toBe(true);
    expect(output.fragments).toEqual([]);
    expect(output.fields.code).toBeNull();
  });
  it("uses semester and unique code for bare titles without guessing which lines are titles", async () => {
    const output = await extract([
      [
        "Taller sin rótulo",
        ...first.slice(1, -1),
        "COURSE DESCRIPTION",
        "Primera línea.",
        "Otro título sin rótulo",
        ...second.slice(1),
      ],
    ]);
    expect(output.privateCourseCards?.map((c) => [c.code, c.title])).toEqual([
      ["X-SYN-A", null],
      ["X-SYN-B", null],
    ]);
    expect(
      output.privateCourseCards?.[0]?.quotes.some(
        (q) => q.field === "contents",
      ),
    ).toBe(false);
    expect(output.privateCourseCards?.[1]?.quotes).toContainEqual({
      field: "contents",
      page: 1,
      text: "COURSE DESCRIPTION: Evidencia beta.",
    });
  });

  it("omits both occurrences of a duplicate without hiding a separately delimited unique card", async () => {
    const duplicate = first.map((line) =>
      line.replace("Taller I", "Taller III"),
    );
    const output = await extract([first, second, duplicate]);
    expect(output.privateCourseCards?.map((card) => card.code)).toEqual([
      "X-SYN-B",
    ]);
    expect(output.fragments).toEqual([]);
  });
  it("drops lecturer names continued onto the next page and never quotes across redactions", async () => {
    const output = await extract([
      [...first.slice(0, -1), "COURSE DESCRIPTION", "LECTURER:"],
      [
        "DOCENTE FICTICIO",
        "Contenido anterior.",
        "SUBJECT NAME: Taller II",
        "SEMESTER SPRING",
        "SUBJECT CODE: X-SYN-B",
        "ECTS CREDIT VALUE: 3",
        "COURSE DESCRIPTION: Antes ficticio@example.test después.",
      ],
    ]);
    expect(output.privateCourseCards).toHaveLength(2);
    expect(JSON.stringify(output)).not.toContain("DOCENTE FICTICIO");
    expect(JSON.stringify(output)).not.toContain("ficticio@example.test");
    expect(
      output.privateCourseCards?.[1]?.quotes.some(
        (q) => q.field === "contents",
      ),
    ).toBe(false);
  });
  it("caps a literal excerpt and keeps the remaining description private to the original", async () => {
    // Narrow glyphs keep the first 200 characters inside the fixture's page.
    const long = `${"i".repeat(220)}FINAL PRIVADO`;
    const output = await extract([
      [...first.slice(0, -1), "COURSE DESCRIPTION", long, ...second],
    ]);
    expect(
      output.privateCourseCards?.[0]?.quotes.find((q) => q.field === "contents")
        ?.text,
    ).toBe(long.slice(0, 200));
    expect(JSON.stringify(output.privateCourseCards)).not.toContain(
      "FINAL PRIVADO",
    );
  });

  it("does not join a card across the removed directory pages", async () => {
    const output = await extract([
      ...Array.from({ length: 9 }, () => []),
      first.slice(0, -1),
      ["Directorio ficticio"],
      ["Directorio ficticio"],
      ["COURSE DESCRIPTION: Evidencia sin identidad.", ...second],
    ]);
    expect(output.privateCourseCards).toEqual([]);
    expect(output.fragments).toEqual([]);
  });
});
