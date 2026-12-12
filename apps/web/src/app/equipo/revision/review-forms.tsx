"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { FormErrorSummary } from "../../../components/form-error";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { publishReview, saveReviewNote } from "./actions";

const controlClass =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ring";

export function ReviewNoteForm({
  captureId,
  extractionId,
}: {
  captureId: string;
  extractionId: string | null;
}) {
  const t = useTranslations("ReviewQueue");
  const errors = useTranslations("ReviewErrors");
  const [result, action, pending] = useActionState(
    saveReviewNote.bind(null, captureId, extractionId),
    null,
  );
  return (
    <form
      action={action}
      aria-labelledby="review-actions"
      className="space-y-3"
    >
      <h3 id="review-actions" className="text-lg font-semibold">
        {t("reviewActions")}
      </h3>
      <FormErrorSummary
        id="review-note-error"
        errors={result ? { summary: errors(result.error) } : null}
      />
      <div className="space-y-2">
        <Label htmlFor="review-notes">{t("note")}</Label>
        <textarea
          id="review-notes"
          name="notes"
          required
          maxLength={2000}
          rows={3}
          aria-describedby="review-notes-help"
          className={controlClass}
        />
        <p id="review-notes-help" className="text-sm text-muted-foreground">
          {t("noteHelp")}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          name="decision"
          value="in_review"
          variant="outline"
          disabled={pending}
        >
          {t("annotate")}
        </Button>
        <Button
          type="submit"
          name="decision"
          value="rejected"
          variant="destructive"
          disabled={pending}
        >
          {t("reject")}
        </Button>
      </div>
      {pending && <p role="status">{t("saving")}</p>}
    </form>
  );
}

export function PublishReviewForm({
  captureId,
  extractionId,
  plans,
}: {
  captureId: string;
  extractionId: string;
  plans: { id: string; label: string }[];
}) {
  const t = useTranslations("ReviewQueue");
  const errors = useTranslations("ReviewErrors");
  const [result, action, pending] = useActionState(
    publishReview.bind(null, captureId, extractionId),
    null,
  );
  const labelCounts = new Map<string, number>();
  for (const { label } of plans) {
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }
  return (
    <form
      action={action}
      aria-labelledby="publish-heading"
      className="space-y-3"
    >
      <h3 id="publish-heading" className="text-lg font-semibold">
        {t("publication")}
      </h3>
      <FormErrorSummary
        id="review-publication-error"
        errors={result ? { summary: errors(result.error) } : null}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="academic-year">{t("academicYear")}</Label>
          <Input
            id="academic-year"
            name="academicYear"
            required
            pattern="[1-9][0-9]{3}-[0-9]{2}"
            maxLength={7}
            aria-describedby="academic-year-help"
          />
          <p id="academic-year-help" className="text-sm text-muted-foreground">
            {t("academicYearHelp")}
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="review-period">{t("period")}</Label>
          <select
            id="review-period"
            name="period"
            required
            defaultValue=""
            className={controlClass}
          >
            <option value="" disabled>
              {t("choosePeriod")}
            </option>
            {(["S1", "S2", "anual", "desconocido"] as const).map((value) => (
              <option key={value} value={value}>
                {t("periodOption", { value })}
              </option>
            ))}
          </select>
        </div>
        <fieldset
          className="space-y-2 sm:col-span-2"
          aria-describedby="review-plans-help"
        >
          <legend className="text-sm font-medium">{t("plans")}</legend>
          <p id="review-plans-help" className="text-sm text-muted-foreground">
            {t(plans.length ? "plansHelp" : "noPlans")}
          </p>
          {plans.map(({ id, label }) => (
            <label key={id} className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="studyPlanId" value={id} />
              {(labelCounts.get(label) ?? 0) > 1
                ? t("planOptionWithId", { label, id })
                : label}
            </label>
          ))}
        </fieldset>
      </div>
      <Button type="submit" disabled={pending}>
        {t(pending ? "saving" : "publish")}
      </Button>
    </form>
  );
}
