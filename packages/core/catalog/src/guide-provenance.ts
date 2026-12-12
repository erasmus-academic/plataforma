type GuideProvenance = {
  institutionId: string;
  connector: string;
  code: string | null;
  captureId: string | null;
  fileHash: string | null;
  textHash: string | null;
  normalizer: string | null;
};

export function sameGuideProvenance(
  left: GuideProvenance,
  right: GuideProvenance,
): boolean {
  return (
    left.institutionId === right.institutionId &&
    left.connector === right.connector &&
    left.code !== null &&
    left.code === right.code &&
    Boolean(
      (left.captureId && left.captureId === right.captureId) ||
        (left.fileHash && left.fileHash === right.fileHash) ||
        (left.textHash &&
          left.textHash === right.textHash &&
          left.normalizer &&
          left.normalizer === right.normalizer),
    )
  );
}
