"use server";

import { CatalogError, type Period, publishReviewedCapture } from "@ea/catalog";
import { markCourseEditionSuperseded } from "@ea/memory";
import {
  CaptureNotFoundError,
  CaptureNotReviewableError,
  CaptureReviewConflictError,
  InvalidSourceUrlError,
  recordCaptureReview,
} from "@ea/sources";
import { redirect } from "next/navigation";
import { requireAccess } from "../../../lib/access";
import { isCaptureId } from "./capture-id";

const path = "/equipo/revision";
export type ReviewFormError = {
  error: "invalid" | "stale" | "evidence" | "provenance" | "plan" | "older";
};

export async function saveReviewNote(
  captureId: string,
  extractionId: string | null,
  _previous: ReviewFormError | null,
  data: FormData,
): Promise<ReviewFormError> {
  const actor = await requireAccess("team.catalog.review", path);
  const action = data.get("decision");
  const notes = data.get("notes");
  if (
    !isCaptureId(captureId) ||
    (extractionId !== null && !isCaptureId(extractionId)) ||
    (action !== "in_review" && action !== "rejected") ||
    typeof notes !== "string" ||
    !notes.trim() ||
    notes.length > 2000
  )
    return { error: "invalid" };

  try {
    await recordCaptureReview({
      captureId,
      decision: action,
      notes: notes.trim(),
      decidedBy: actor.userId,
      expectedExtractionId: extractionId,
    });
  } catch (error) {
    if (
      error instanceof CaptureReviewConflictError ||
      error instanceof CaptureNotFoundError ||
      error instanceof CaptureNotReviewableError
    ) {
      return { error: "stale" };
    }
    throw error;
  }
  redirect(`${path}?captura=${captureId}&resultado=${action}`);
}

export async function publishReview(
  captureId: string,
  extractionId: string,
  _previous: ReviewFormError | null,
  data: FormData,
): Promise<ReviewFormError> {
  const actor = await requireAccess("team.catalog.publish", path);
  if (!(data instanceof FormData)) return { error: "invalid" };
  const academicYears = data.getAll("academicYear");
  const periods = data.getAll("period");
  const studyPlanIds = data.getAll("studyPlanId");
  const [academicYear] = academicYears;
  const [period] = periods;

  if (
    !isCaptureId(captureId) ||
    !isCaptureId(extractionId) ||
    academicYears.length !== 1 ||
    periods.length !== 1 ||
    typeof academicYear !== "string" ||
    typeof period !== "string" ||
    !studyPlanIds.every(isCaptureId) ||
    [...data.keys()].some(
      (key) =>
        !["academicYear", "period", "studyPlanId"].includes(key) &&
        !key.startsWith("$ACTION_"),
    )
  ) {
    return { error: "invalid" };
  }

  try {
    const { changed } = await publishReviewedCapture(
      {
        captureId,
        extractionId,
        academicYear,
        periodNormalized: period as Period,
        studyPlanIds,
      },
      actor.userId,
      {
        async onEditionSuperseded(event, tx) {
          await markCourseEditionSuperseded(event, tx);
        },
      },
    );
    redirect(
      `${path}?captura=${captureId}&resultado=${changed ? "published" : "unchanged"}`,
    );
  } catch (error) {
    if (
      error instanceof CaptureReviewConflictError ||
      error instanceof CaptureNotFoundError ||
      error instanceof CaptureNotReviewableError
    ) {
      return { error: "stale" };
    }
    if (error instanceof CatalogError) {
      if (error.reason === "edition_provenance_conflict")
        return { error: "provenance" };
      if (
        error.reason === "plan_issuer_mismatch" ||
        error.reason === "plan_course_conflict"
      )
        return { error: "plan" };
      if (error.reason === "capture_not_newer") return { error: "older" };
      return { error: "evidence" };
    }
    if (error instanceof InvalidSourceUrlError) return { error: "evidence" };
    if (error instanceof Error && error.name === "ZodError")
      return { error: "invalid" };
    throw error;
  }
}
