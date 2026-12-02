import { describe, expect, it } from "vitest";
import { aggregateValueIndicators } from "./value-indicators-aggregator.ts";
import {
  InvalidValueIndicatorsOptionsError,
  MIN_VALUE_INDICATORS_GROUP_SIZE,
  type ValueIndicatorContextRow,
  type ValueIndicatorDraftRow,
  type ValueIndicatorVersionRow,
} from "./value-indicators-types.ts";

const INST_PUBLIC = "11111111-1111-4111-8111-111111111111";
const INST_SUPPRESSED = "99999999-9999-4999-8999-999999999999";
const DEGREE_PUBLIC = "dddd1111-1111-4111-8111-111111111111";
const DEGREE_SUPPRESSED = "dddd9999-9999-4999-8999-999999999999";
const DEST_1 = "aaaa1111-1111-4111-8111-111111111111";
const DEST_2 = "bbbb2222-2222-4222-8222-222222222222";
const FIXED_NOW = new Date("2027-03-15T10:00:00.000Z");

describe("value indicators k-anonymity and privacy guarantees", () => {
  it("enforces hard floor minGroupSize >= 5 and rejects invalid options without echoing input", () => {
    expect(MIN_VALUE_INDICATORS_GROUP_SIZE).toBe(5);

    for (const invalidSize of [
      -1,
      0,
      1,
      2,
      3,
      4,
      4.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(() =>
        aggregateValueIndicators(
          { contexts: [], drafts: [], versions: [] },
          { minGroupSize: invalidSize, generatedAt: FIXED_NOW },
        ),
      ).toThrow(InvalidValueIndicatorsOptionsError);
    }

    let caughtError: Error | null = null;
    try {
      aggregateValueIndicators(
        { contexts: [], drafts: [], versions: [] },
        { academicYear: "secret-student@example.test", generatedAt: FIXED_NOW },
      );
    } catch (error) {
      caughtError = error instanceof Error ? error : null;
    }
    expect(caughtError).toBeInstanceOf(InvalidValueIndicatorsOptionsError);
    expect(caughtError?.message).not.toContain("secret-student@example.test");
  });

  it("suppresses groups with fewer than 5 distinct students even if they have many proposals", () => {
    const base = new Date("2027-02-01T08:00:00.000Z");
    const contexts: ValueIndicatorContextRow[] = [];
    const drafts: ValueIndicatorDraftRow[] = [];
    const versions: ValueIndicatorVersionRow[] = [];

    // Only 4 distinct students, each creating 2 destinations (8 proposals total):
    // MUST still be suppressed because distinct students = 4 < 5.
    for (let i = 1; i <= 4; i += 1) {
      const userId = `small-group-student-${i}`;
      contexts.push({
        userId,
        institutionId: INST_SUPPRESSED,
        degreeId: DEGREE_SUPPRESSED,
        academicYear: "2026-27",
      });
      for (const dest of [DEST_1, DEST_2]) {
        const draftId = `draft-${userId}-${dest}`;
        drafts.push({
          id: draftId,
          userId,
          originInstitutionId: INST_SUPPRESSED,
          destinationInstitutionId: dest,
          academicYear: "2026-27",
          createdAt: base,
        });
        versions.push({
          userId,
          draftId,
          originInstitutionId: INST_SUPPRESSED,
          destinationInstitutionId: dest,
          versionNumber: 1,
          academicYear: "2026-27",
          doubts: [{ id: "d1", resolved: false }],
          createdAt: new Date(base.getTime() + 3_600_000),
        });
      }
    }

    const report = aggregateValueIndicators(
      { contexts, drafts, versions },
      { generatedAt: FIXED_NOW },
    );

    expect(report.publishedGroupsCount).toBe(0);
    expect(report.groups).toEqual([]);
    expect(report.suppressedGroupsCount).toBe(1);
    expect(report.suppressedProposalsCount).toBe(8);

    const serialized = JSON.stringify(report);
    // Must not reveal which institution or degree was suppressed.
    expect(serialized).not.toContain(INST_SUPPRESSED);
    expect(serialized).not.toContain(DEGREE_SUPPRESSED);
  });

  it("supports raising minGroupSize above 5 while never lowering below 5", () => {
    const base = new Date("2027-02-01T08:00:00.000Z");
    const contexts: ValueIndicatorContextRow[] = [];
    const drafts: ValueIndicatorDraftRow[] = [];
    const versions: ValueIndicatorVersionRow[] = [];

    for (let i = 1; i <= 5; i += 1) {
      const userId = `u-${i}`;
      contexts.push({
        userId,
        institutionId: INST_PUBLIC,
        degreeId: DEGREE_PUBLIC,
        academicYear: "2026-27",
      });
      drafts.push({
        id: `d-${i}`,
        userId,
        originInstitutionId: INST_PUBLIC,
        destinationInstitutionId: DEST_1,
        academicYear: "2026-27",
        createdAt: base,
      });
      versions.push({
        userId,
        draftId: `d-${i}`,
        originInstitutionId: INST_PUBLIC,
        destinationInstitutionId: DEST_1,
        versionNumber: 1,
        academicYear: "2026-27",
        doubts: [],
        createdAt: new Date(base.getTime() + 3_600_000),
      });
    }

    const atFive = aggregateValueIndicators(
      { contexts, drafts, versions },
      { minGroupSize: 5, generatedAt: FIXED_NOW },
    );
    expect(atFive.publishedGroupsCount).toBe(1);
    expect(atFive.suppressedGroupsCount).toBe(0);

    const atSix = aggregateValueIndicators(
      { contexts, drafts, versions },
      { minGroupSize: 6, generatedAt: FIXED_NOW },
    );
    expect(atSix.publishedGroupsCount).toBe(0);
    expect(atSix.suppressedGroupsCount).toBe(1);
    expect(atSix.suppressedProposalsCount).toBe(5);
    expect(JSON.stringify(atSix)).not.toContain(DEGREE_PUBLIC);
  });

  it("never leaks emails, userIds, draftIds, destinationIds, titles, notes or doubt texts into serialized JSON", () => {
    const base = new Date("2027-02-01T08:00:00.000Z");
    const contexts: ValueIndicatorContextRow[] = [];
    const drafts: ValueIndicatorDraftRow[] = [];
    const versions: ValueIndicatorVersionRow[] = [];

    const forbiddenStrings: string[] = [
      DEST_1,
      INST_SUPPRESSED,
      DEGREE_SUPPRESSED,
    ];

    for (let i = 1; i <= 5; i += 1) {
      const userId = `usr-private-person-${i}`;
      const email = `fictitious.student.${i}@example.test`;
      const draftId = `draft-secret-${i}`;
      const title = `Mi propuesta privada secreta ${i}`;
      const note = `Nota privada confidencial ${i}`;
      const doubtText = `Duda personal con nombre ficticio ${i}`;
      const doubtId = `doubt-secret-id-${i}`;

      forbiddenStrings.push(
        userId,
        email,
        draftId,
        title,
        note,
        doubtText,
        doubtId,
      );

      // Simulate extra unexpected properties attached to raw objects to ensure
      // the aggregator copies only explicit aggregate metrics.
      contexts.push({
        userId,
        institutionId: INST_PUBLIC,
        degreeId: DEGREE_PUBLIC,
        academicYear: "2026-27",
        email,
      } as ValueIndicatorContextRow);

      drafts.push({
        id: draftId,
        userId,
        originInstitutionId: INST_PUBLIC,
        destinationInstitutionId: DEST_1,
        academicYear: "2026-27",
        createdAt: base,
        title,
        notes: note,
      } as ValueIndicatorDraftRow);

      versions.push({
        userId,
        draftId,
        originInstitutionId: INST_PUBLIC,
        destinationInstitutionId: DEST_1,
        versionNumber: 1,
        academicYear: "2026-27",
        doubts: [
          {
            id: doubtId,
            resolved: false,
            text: doubtText,
          } as ValueIndicatorVersionRow["doubts"][number],
        ],
        createdAt: new Date(base.getTime() + i * 3_600_000),
      });
    }

    // Add 2 students in a suppressed group whose identifiers must also stay hidden.
    for (let i = 1; i <= 2; i += 1) {
      const userId = `suppressed-user-${i}`;
      forbiddenStrings.push(userId);
      contexts.push({
        userId,
        institutionId: INST_SUPPRESSED,
        degreeId: DEGREE_SUPPRESSED,
        academicYear: "2027-28",
      });
      versions.push({
        userId,
        draftId: null,
        originInstitutionId: INST_SUPPRESSED,
        destinationInstitutionId: DEST_1,
        versionNumber: 1,
        academicYear: "2027-28",
        doubts: [],
        createdAt: new Date(base.getTime() + 7_200_000),
      });
    }

    const report = aggregateValueIndicators(
      { contexts, drafts, versions },
      { generatedAt: FIXED_NOW },
    );

    expect(report.publishedGroupsCount).toBe(1);
    expect(report.suppressedGroupsCount).toBe(1);

    const serialized = JSON.stringify(report);
    for (const secret of forbiddenStrings) {
      expect(serialized).not.toContain(secret);
    }
    expect(serialized).not.toMatch(/@/);
    expect(serialized).not.toContain("2027-28");
  });
});
