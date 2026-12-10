import { containsForbiddenAcademicStatusTerm } from "@ea/mobility";
import { describe, expect, it } from "vitest";
import es from "../../../../messages/es.json";

describe("StudentCourses i18n copy (M6-13)", () => {
  it("contains zero forbidden academic endorsement terms", () => {
    for (const [key, value] of Object.entries(es.StudentCourses)) {
      expect(
        containsForbiddenAcademicStatusTerm(value),
        `StudentCourses.${key} must not contain forbidden academic terms`,
      ).toBe(false);
    }
  });

  it("contains no hardcoded demo course names, codes, or sample institution names", () => {
    const allCopy = Object.values(es.StudentCourses).join("\n");
    for (const demoToken of [
      "SIM-101",
      "SIM-102",
      "SIM-103",
      "Pensamiento computacional",
      "Universidad Autónoma de Madrid",
      "Grado en Ciencia e Ingeniería de Datos",
    ]) {
      expect(allCopy).not.toContain(demoToken);
    }
  });
});
