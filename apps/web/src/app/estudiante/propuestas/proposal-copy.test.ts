import {
  containsForbiddenAcademicStatusTerm,
  PROPOSAL_RECOMMENDATION_NOTICE,
  PROPOSAL_UNOFFICIAL_MARK,
} from "@ea/mobility";
import { describe, expect, it } from "vitest";
import messages from "../../../../messages/es.json";

describe("StudentProposals copy guard (I2-10, D05, D19)", () => {
  it("keeps the exact mandatory recommendation notice in messages/es.json", () => {
    expect(messages.StudentProposals.disclaimer).toBe(
      PROPOSAL_RECOMMENDATION_NOTICE,
    );
  });

  it("shows the «NO OFICIAL» mark for versions and the PDF export", () => {
    expect(messages.StudentProposals.unofficialMark).toBe(
      PROPOSAL_UNOFFICIAL_MARK,
    );
    expect(messages.StudentProposals.exportPdfNamed).toContain(
      PROPOSAL_UNOFFICIAL_MARK,
    );
    expect(messages.StudentProposals.unofficialNote).toContain(
      PROPOSAL_UNOFFICIAL_MARK,
    );
  });

  it("labels every block status with visible text", () => {
    const blockStatus = messages.StudentProposals.blockStatus;
    for (const label of ["Recomendada", "Condicional", "Sin evaluar"]) {
      expect(blockStatus).toContain(label);
    }
  });

  it("never uses forbidden academic endorsement wording in Student, StudentProposals or the analysis link", () => {
    const entries: [string, string][] = [
      ...Object.entries(messages.Student).map(
        ([key, value]): [string, string] => [`Student.${key}`, value],
      ),
      ...Object.entries(messages.StudentProposals).map(
        ([key, value]): [string, string] => [`StudentProposals.${key}`, value],
      ),
      [
        "StudentAnalysis.proposalFromAnalysisLink",
        messages.StudentAnalysis.proposalFromAnalysisLink,
      ],
    ];
    const offenders = entries
      .filter(([, value]) => containsForbiddenAcademicStatusTerm(value))
      .map(([key, value]) => `${key}: ${value}`);
    expect(offenders).toEqual([]);
  });
});
