import {
  buildUamGuideUrl,
  buildUrjcGuideUrl,
  type ConnectorFetchOptions,
  type ExtractCaptureWithConnectorOptions,
  fetchOriginGuideIfPending,
  listSourceSummaries,
  parseUamGuideUrl,
  parseUrjcGuideUrl,
  UAM_CONNECTOR_ID,
} from "@ea/sources";
import { UAM_BATCH_SPEC, URJC_BATCH_SPEC } from "./origin-guide-specs.ts";
import {
  canRecoverGuideAttempt,
  inspectOneGuide,
  resolveInstitutionByDomain,
} from "./pilot-batch-core.ts";

type RecoveryStage =
  | {
      kind: "fetch";
      attemptId: string;
      jobId: string;
      options?: ConnectorFetchOptions;
    }
  | {
      kind: "extract";
      attemptId: string;
      captureId: string;
      options?: ExtractCaptureWithConnectorOptions;
    };

/** Recheck the attempt and policy under the locks held through this stage. */
export function recoverOriginGuide(sourceId: string, stage: RecoveryStage) {
  const jobId = stage.kind === "fetch" ? stage.jobId : stage.attemptId;
  return fetchOriginGuideIfPending(
    sourceId,
    jobId,
    async (src, tx) => {
      const uam = src.connector === UAM_CONNECTOR_ID;
      const spec = uam ? UAM_BATCH_SPEC : URJC_BATCH_SPEC;
      const params = uam
        ? parseUamGuideUrl(src.url)
        : parseUrjcGuideUrl(src.url);
      if (!params) return false;
      const sigma = "formFields" in params;
      const url = sigma ? buildUamGuideUrl(params) : buildUrjcGuideUrl(params);
      const code = sigma
        ? params.formFields._codAsignatura
        : params.subjectCode;
      if (!code || url !== src.url) return false;
      const [summary] = await listSourceSummaries([url], tx);
      if (summary?.source.id !== sourceId) return false;
      const institution = await resolveInstitutionByDomain(spec.legalNoticeUrl);
      const state = await inspectOneGuide(
        {
          guideUrl: url,
          code,
          title: "",
          courseYear: null,
          credits: null,
          period: null,
          language: null,
        },
        spec,
        institution.id,
        new Map([[url, summary]]),
        new Set(),
        new Map(),
        true,
        tx,
      );
      if (
        stage.kind === "fetch" &&
        canRecoverGuideAttempt(state, spec.connectorId, stage.attemptId)
      )
        return "fetch";
      // Only resume the download committed by this job. A later source
      // attempt, extraction, purge or review must not be overridden.
      const { lastAttempt, capture, latestCapture, review } = state;
      if (
        state.policy.ok &&
        !state.extraction &&
        lastAttempt?.id === jobId &&
        lastAttempt.outcome === "downloaded" &&
        capture?.status === "downloaded" &&
        lastAttempt.captureId === capture.captureId &&
        latestCapture?.id === capture.captureId &&
        !capture.originalPurged &&
        review?.latestDecision === "pending" &&
        review.decidedAt === null
      )
        return { resumeCaptureId: capture.captureId };
      return false;
    },
    stage.kind === "fetch"
      ? stage.options
      : {
          ...stage.options,
          extractPendingCaptureId: stage.captureId,
        },
  );
}
