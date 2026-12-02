import { containsForbiddenAcademicStatusTerm } from "@ea/mobility";
import { describe, expect, it } from "vitest";
import es from "../../../../messages/es.json";

describe("StudentContext i18n copy (I2-08)", () => {
  it("contains zero forbidden academic endorsement terms", () => {
    for (const [key, value] of Object.entries(es.StudentContext)) {
      expect(
        containsForbiddenAcademicStatusTerm(value),
        `StudentContext.${key} must not contain forbidden academic terms`,
      ).toBe(false);
    }
  });

  it("clearly reminds students not to upload transcripts or grades", () => {
    expect(es.StudentContext.privacyBody.toLowerCase()).toContain("expediente");
    expect(es.StudentContext.privacyBody.toLowerCase()).toContain("borrar");
  });
});
