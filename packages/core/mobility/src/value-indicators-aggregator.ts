import { resolveValueIndicatorsOptions } from "./value-indicators-options.ts";
import {
  roundTwoDecimals,
  summarizeDraftToFirstVersionHours,
  summarizeVersionsPerProposal,
} from "./value-indicators-stats.ts";
import type {
  ReturnedWithChangesIndicator,
  ValueIndicatorContextRow,
  ValueIndicatorDoubtState,
  ValueIndicatorDraftRow,
  ValueIndicatorsAggregationInput,
  ValueIndicatorsGroup,
  ValueIndicatorsReport,
  ValueIndicatorsReportOptions,
  ValueIndicatorVersionRow,
} from "./value-indicators-types.ts";

const MS_PER_HOUR = 3_600_000;

const UNAVAILABLE_RETURNED_WITH_CHANGES: ReturnedWithChangesIndicator = {
  status: "unavailable_until_external_fact_or_i5",
  count: null,
};

type GroupAccumulator = {
  institutionId: string;
  degreeId: string;
  academicYear: string | null;
  studentIds: Set<string>;
  proposalCount: number;
  draftToFirstVersionHours: number[];
  omittedWithoutDraftCount: number;
  versionCounts: number[];
  totalVersions: number;
  openDoubtsFirstVersionTotal: number;
  openDoubtsFinalVersionTotal: number;
  openDoubtsAllVersionsTotal: number;
  doubtsClosedBeforeFinalTotal: number;
};

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function collectOpenDoubtIds(
  doubts: readonly ValueIndicatorDoubtState[],
): Set<string> {
  const openIds = new Set<string>();
  for (const doubt of doubts) {
    if (
      !doubt.resolved &&
      typeof doubt.id === "string" &&
      doubt.id.length > 0
    ) {
      openIds.add(doubt.id);
    }
  }
  return openIds;
}

function resolveMatchingDraft(
  firstVersion: ValueIndicatorVersionRow,
  proposalKey: string,
  draftById: ReadonlyMap<string, ValueIndicatorDraftRow>,
  draftByProposalKey: ReadonlyMap<string, ValueIndicatorDraftRow>,
): ValueIndicatorDraftRow | null {
  if (firstVersion.draftId !== null) {
    const byId = draftById.get(firstVersion.draftId);
    if (
      byId &&
      byId.userId === firstVersion.userId &&
      byId.destinationInstitutionId === firstVersion.destinationInstitutionId
    ) {
      return byId;
    }
    return null;
  }
  return draftByProposalKey.get(proposalKey) ?? null;
}

/**
 * Pure, deterministic aggregator for university value indicators (I2-13, D17).
 *
 * Computes metrics exclusively from `student_context`, `proposal_draft` and
 * `proposal_version` projections, suppresses every `(institutionId, degreeId,
 * academicYear)` group below `minGroupSize` (hard floor `>= 5` distinct
 * students), and guarantees no person identifier, email, draft/version id,
 * destination id, title, note or doubt text appears in the output.
 */
export function aggregateValueIndicators(
  input: ValueIndicatorsAggregationInput,
  options: ValueIndicatorsReportOptions = {},
): ValueIndicatorsReport {
  const resolved = resolveValueIndicatorsOptions(options);

  const contextByUser = new Map<string, ValueIndicatorContextRow>();
  for (const context of input.contexts) {
    contextByUser.set(context.userId, context);
  }

  const draftById = new Map<string, ValueIndicatorDraftRow>();
  const draftByProposalKey = new Map<string, ValueIndicatorDraftRow>();
  for (const draft of input.drafts) {
    draftById.set(draft.id, draft);
    draftByProposalKey.set(
      `${draft.userId}\0${draft.destinationInstitutionId}`,
      draft,
    );
  }

  const versionsByProposal = new Map<string, ValueIndicatorVersionRow[]>();
  for (const version of input.versions) {
    const key = `${version.userId}\0${version.destinationInstitutionId}`;
    const existing = versionsByProposal.get(key);
    if (existing) {
      existing.push(version);
    } else {
      versionsByProposal.set(key, [version]);
    }
  }

  const groupsByKey = new Map<string, GroupAccumulator>();
  let omittedWithoutContextProposalsCount = 0;

  for (const [proposalKey, proposalVersions] of versionsByProposal) {
    const sortedVersions = [...proposalVersions].sort(
      (a, b) =>
        a.versionNumber - b.versionNumber ||
        a.createdAt.getTime() - b.createdAt.getTime(),
    );
    const firstVersion = sortedVersions[0];
    const finalVersion = sortedVersions[sortedVersions.length - 1];
    if (!firstVersion || !finalVersion) continue;

    const context = contextByUser.get(firstVersion.userId);
    if (
      !context ||
      context.institutionId !== firstVersion.originInstitutionId
    ) {
      omittedWithoutContextProposalsCount += 1;
      continue;
    }

    const matchingDraft = resolveMatchingDraft(
      firstVersion,
      proposalKey,
      draftById,
      draftByProposalKey,
    );

    const academicYear =
      finalVersion.academicYear ??
      firstVersion.academicYear ??
      matchingDraft?.academicYear ??
      context.academicYear ??
      null;

    if (
      resolved.academicYear !== null &&
      academicYear !== resolved.academicYear
    ) {
      continue;
    }

    const groupKey = `${context.institutionId}\0${context.degreeId}\0${academicYear ?? ""}`;
    let acc = groupsByKey.get(groupKey);
    if (!acc) {
      acc = {
        institutionId: context.institutionId,
        degreeId: context.degreeId,
        academicYear,
        studentIds: new Set<string>(),
        proposalCount: 0,
        draftToFirstVersionHours: [],
        omittedWithoutDraftCount: 0,
        versionCounts: [],
        totalVersions: 0,
        openDoubtsFirstVersionTotal: 0,
        openDoubtsFinalVersionTotal: 0,
        openDoubtsAllVersionsTotal: 0,
        doubtsClosedBeforeFinalTotal: 0,
      };
      groupsByKey.set(groupKey, acc);
    }

    acc.studentIds.add(firstVersion.userId);
    acc.proposalCount += 1;
    acc.versionCounts.push(sortedVersions.length);
    acc.totalVersions += sortedVersions.length;

    if (
      matchingDraft &&
      firstVersion.createdAt.getTime() >= matchingDraft.createdAt.getTime()
    ) {
      const elapsedHours =
        (firstVersion.createdAt.getTime() - matchingDraft.createdAt.getTime()) /
        MS_PER_HOUR;
      acc.draftToFirstVersionHours.push(elapsedHours);
    } else {
      acc.omittedWithoutDraftCount += 1;
    }

    const firstOpenIds = collectOpenDoubtIds(firstVersion.doubts);
    const finalOpenIds = collectOpenDoubtIds(finalVersion.doubts);

    acc.openDoubtsFirstVersionTotal += firstOpenIds.size;
    acc.openDoubtsFinalVersionTotal += finalOpenIds.size;

    for (const version of sortedVersions) {
      acc.openDoubtsAllVersionsTotal += collectOpenDoubtIds(
        version.doubts,
      ).size;
    }

    let closedCount = 0;
    for (const openId of firstOpenIds) {
      if (!finalOpenIds.has(openId)) {
        closedCount += 1;
      }
    }
    acc.doubtsClosedBeforeFinalTotal += closedCount;
  }

  const publishedGroups: ValueIndicatorsGroup[] = [];
  let suppressedGroupsCount = 0;
  let suppressedProposalsCount = 0;

  for (const acc of groupsByKey.values()) {
    if (acc.studentIds.size < resolved.minGroupSize) {
      suppressedGroupsCount += 1;
      suppressedProposalsCount += acc.proposalCount;
      continue;
    }

    const closureRate =
      acc.openDoubtsFirstVersionTotal > 0
        ? roundTwoDecimals(
            acc.doubtsClosedBeforeFinalTotal / acc.openDoubtsFirstVersionTotal,
          )
        : null;

    publishedGroups.push({
      institutionId: acc.institutionId,
      degreeId: acc.degreeId,
      academicYear: acc.academicYear,
      studentCount: acc.studentIds.size,
      proposalCount: acc.proposalCount,
      draftToFirstVersionHours: summarizeDraftToFirstVersionHours(
        acc.draftToFirstVersionHours,
        acc.omittedWithoutDraftCount,
      ),
      versionsPerProposal: summarizeVersionsPerProposal(acc.versionCounts),
      openDoubtsFirstVersion: {
        total: acc.openDoubtsFirstVersionTotal,
        meanPerProposal: roundTwoDecimals(
          acc.openDoubtsFirstVersionTotal / acc.proposalCount,
        ),
      },
      openDoubtsFinalVersion: {
        total: acc.openDoubtsFinalVersionTotal,
        meanPerProposal: roundTwoDecimals(
          acc.openDoubtsFinalVersionTotal / acc.proposalCount,
        ),
      },
      openDoubtsAcrossAllVersions: {
        total: acc.openDoubtsAllVersionsTotal,
        meanPerVersion: roundTwoDecimals(
          acc.openDoubtsAllVersionsTotal / acc.totalVersions,
        ),
      },
      doubtsClosedBeforeFinal: {
        total: acc.doubtsClosedBeforeFinalTotal,
        closureRate,
      },
      returnedWithChanges: { ...UNAVAILABLE_RETURNED_WITH_CHANGES },
    });
  }

  publishedGroups.sort(
    (a, b) =>
      compareAscii(a.institutionId, b.institutionId) ||
      compareAscii(a.degreeId, b.degreeId) ||
      compareAscii(a.academicYear ?? "", b.academicYear ?? ""),
  );

  return {
    schemaVersion: 1,
    generatedAt: resolved.generatedAt.toISOString(),
    academicYearFilter: resolved.academicYear,
    minGroupSize: resolved.minGroupSize,
    publishedGroupsCount: publishedGroups.length,
    suppressedGroupsCount,
    suppressedProposalsCount,
    omittedWithoutContextProposalsCount,
    groups: publishedGroups,
  };
}
