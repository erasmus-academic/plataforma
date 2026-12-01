import type { FragmentField, getReviewDetail } from "@ea/sources";
import { getFormatter, getTranslations } from "next-intl/server";

type Detail = NonNullable<Awaited<ReturnType<typeof getReviewDetail>>>;

export async function ReviewExtraction({
  extraction,
  fragments,
}: Pick<Detail, "extraction" | "fragments">) {
  const [t, labels, common, format] = await Promise.all([
    getTranslations("ReviewQueue"),
    getTranslations("ReviewFields"),
    getTranslations("ReviewCommon"),
    getFormatter(),
  ]);
  if (!extraction)
    return (
      <section aria-labelledby="extraction-heading" className="space-y-2">
        <h3 id="extraction-heading" className="text-lg font-semibold">
          {t("extraction")}
        </h3>
        <p>{t("noExtraction")}</p>
      </section>
    );
  const {
    extractedFields: fields,
    qualityReport,
    piiRemovedCount,
  } = extraction;
  const fieldLabel = (field: FragmentField) =>
    labels(
      field === "contents"
        ? "guideContents"
        : field === "learningOutcomes"
          ? "outcomes"
          : field,
    );
  const values = {
    ...fields,
    credits: fields.credits?.raw,
    languages: fields.languages.length ? format.list(fields.languages) : null,
  };
  return (
    <div className="min-w-0 space-y-5">
      <section aria-labelledby="extraction-heading" className="space-y-3">
        <h3 id="extraction-heading" className="text-lg font-semibold">
          {t("extraction")}
        </h3>
        <dl className="space-y-2 text-sm">
          {Object.entries(values).map(([field, value]) => (
            <div key={field}>
              <dt className="font-medium">
                {fieldLabel(field as keyof typeof values)}
              </dt>
              <dd className="break-words whitespace-pre-wrap">
                {value ?? common("unknown")}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-labelledby="quality-heading" className="space-y-2 text-sm">
        <h3 id="quality-heading" className="text-lg font-semibold">
          {t("quality")}
        </h3>
        <p>{t("removed", { count: piiRemovedCount })}</p>
        <p>{t(qualityReport.needsReview ? "qualityReview" : "qualityClear")}</p>
        <ul className="list-disc space-y-1 ps-5">
          {qualityReport.reasons.includes("empty_document") && (
            <li>{t("emptyDocument")}</li>
          )}
          {qualityReport.missingFields.map((field) => (
            <li key={field}>
              {t("missingField", { field: fieldLabel(field) })}
            </li>
          ))}
          {qualityReport.doubtfulFields.map(({ field, reason }) => (
            <li key={`${field}:${reason}`}>
              {t("doubtfulField", {
                field: fieldLabel(field),
                reason: t("doubtReason", { value: reason }),
              })}
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="fragments-heading" className="space-y-2">
        <h3 id="fragments-heading" className="text-lg font-semibold">
          {t("fragments")}
        </h3>
        {fragments.length === 0 && <p>{t("noFragments")}</p>}
        <ol className="divide-y border-y text-sm">
          {fragments.map(({ id, field, text, locator }) => (
            <li key={id} className="space-y-1 py-3">
              <p className="font-medium">{fieldLabel(field)}</p>
              <p className="break-words text-muted-foreground">
                {format.list([
                  ...(locator.page === null
                    ? []
                    : [t("locatorPage", { page: locator.page })]),
                  ...(locator.section ? [locator.section] : []),
                  ...(locator.selector ? [locator.selector] : []),
                  t("locatorOffsets", {
                    start: locator.startOffset,
                    end: locator.endOffset,
                  }),
                ])}
              </p>
              <blockquote className="break-words whitespace-pre-wrap border-s ps-3">
                {text}
              </blockquote>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
