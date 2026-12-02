import type {
  DraftToFirstVersionHoursStats,
  VersionsPerProposalStats,
} from "./value-indicators-types.ts";

/** Deterministically rounds a finite number to 2 decimal places without `-0`. */
export function roundTwoDecimals(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Computes the exact median of a non-empty array sorted in ascending order. */
export function computeMedian(sortedAsc: readonly number[]): number {
  const count = sortedAsc.length;
  if (count === 0) {
    throw new RangeError("computeMedian requires a non-empty array");
  }
  const mid = Math.floor(count / 2);
  const upper = sortedAsc[mid] ?? 0;
  if (count % 2 === 1) {
    return upper;
  }
  const lower = sortedAsc[mid - 1] ?? 0;
  return (lower + upper) / 2;
}

/**
 * Computes the 90th percentile of a non-empty ascending array using linear
 * interpolation (R-7 definition: `pos = 0.9 * (n - 1)`).
 */
export function computePercentile90(sortedAsc: readonly number[]): number {
  const count = sortedAsc.length;
  if (count === 0) {
    throw new RangeError("computePercentile90 requires a non-empty array");
  }
  if (count === 1) {
    return sortedAsc[0] ?? 0;
  }
  const position = 0.9 * (count - 1);
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.ceil(position);
  const lower = sortedAsc[lowerIndex] ?? 0;
  const upper = sortedAsc[upperIndex] ?? lower;
  const weight = position - lowerIndex;
  return lower + weight * (upper - lower);
}

/** Computes the arithmetic mean of a non-empty numeric array. */
export function computeMean(values: readonly number[]): number {
  if (values.length === 0) {
    throw new RangeError("computeMean requires a non-empty array");
  }
  let sum = 0;
  for (const value of values) {
    sum += value;
  }
  return sum / values.length;
}

export function summarizeDraftToFirstVersionHours(
  hours: readonly number[],
  omittedWithoutDraftCount: number,
): DraftToFirstVersionHoursStats {
  if (hours.length === 0) {
    return {
      sampleCount: 0,
      omittedWithoutDraftCount,
      medianHours: null,
      p90Hours: null,
      meanHours: null,
    };
  }
  const sorted = [...hours].sort((a, b) => a - b);
  return {
    sampleCount: sorted.length,
    omittedWithoutDraftCount,
    medianHours: roundTwoDecimals(computeMedian(sorted)),
    p90Hours: roundTwoDecimals(computePercentile90(sorted)),
    meanHours: roundTwoDecimals(computeMean(sorted)),
  };
}

export function summarizeVersionsPerProposal(
  versionCounts: readonly number[],
): VersionsPerProposalStats {
  const sorted = [...versionCounts].sort((a, b) => a - b);
  let totalVersions = 0;
  for (const count of sorted) {
    totalVersions += count;
  }
  return {
    proposalCount: sorted.length,
    totalVersions,
    mean: roundTwoDecimals(computeMean(sorted)),
    median: roundTwoDecimals(computeMedian(sorted)),
    max: sorted[sorted.length - 1] ?? 0,
  };
}
