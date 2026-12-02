import { ANALYSIS_DISCLAIMER, containsForbiddenAcademicTerm } from "@ea/engine";
import { describe, expect, it } from "vitest";
import messages from "../../../../messages/es.json";

describe("StudentAnalysis copy guard (I2-09, D05, M5)", () => {
  it("keeps the exact mandatory non-approval disclaimer in messages/es.json", () => {
    expect(messages.StudentAnalysis.disclaimer).toBe(ANALYSIS_DISCLAIMER);
  });

  it("never uses forbidden academic endorsement wording in Student or StudentAnalysis messages", () => {
    const namespaces = {
      Student: messages.Student,
      StudentAnalysis: messages.StudentAnalysis,
    };
    const offenders: string[] = [];
    for (const [namespace, entries] of Object.entries(namespaces)) {
      for (const [key, value] of Object.entries(entries)) {
        if (containsForbiddenAcademicTerm(value)) {
          offenders.push(`${namespace}.${key}: ${value}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
