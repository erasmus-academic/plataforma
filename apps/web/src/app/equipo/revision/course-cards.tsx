import type { getReviewDetail } from "@ea/sources";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

type Detail = NonNullable<Awaited<ReturnType<typeof getReviewDetail>>>;

export async function CourseCards({
  captureId,
  cards,
  card,
}: Pick<Detail, "cards" | "card"> & { captureId: string }) {
  const [t, labels] = await Promise.all([
    getTranslations("ReviewQueue"),
    getTranslations("ReviewFields"),
  ]);
  const label = (
    field: NonNullable<Detail["card"]>["quotes"][number]["field"],
  ) =>
    labels(
      field === "contents"
        ? "guideContents"
        : field === "learningOutcomes"
          ? "outcomes"
          : field,
    );
  return (
    <section aria-labelledby="course-cards" className="min-w-0 space-y-3">
      <h3 id="course-cards" className="text-lg font-semibold">
        {t("courseCards")}
      </h3>
      <p>{t(cards.length ? "privateCardHelp" : "ambiguousCards")}</p>
      <ul className="space-y-1">
        {cards.map(({ code, title }) => (
          <li key={code}>
            <Link
              prefetch={false}
              aria-current={code === card?.code ? "page" : undefined}
              className="underline"
              href={`/equipo/revision?captura=${captureId}&ficha=${encodeURIComponent(code)}#course-card`}
            >
              {title ? `${code} · ${title}` : code}
            </Link>
          </li>
        ))}
      </ul>
      {card && (
        <section
          id="course-card"
          aria-labelledby="card-heading"
          className="space-y-2 border-t pt-3"
        >
          <h4 id="card-heading" className="font-semibold">
            {card.title ? `${card.code} · ${card.title}` : card.code}
          </h4>
          <dl className="space-y-2">
            {card.quotes.map((quote) => (
              <div key={quote.field}>
                <dt className="font-medium">
                  {label(quote.field)} ·{" "}
                  {t("locatorPage", { page: quote.page })}
                </dt>
                <dd>
                  <blockquote className="break-words border-s ps-3">
                    {quote.text}
                  </blockquote>
                </dd>
              </div>
            ))}
          </dl>
          {card.quality.needsReview && <p>{t("qualityReview")}</p>}
          <ul className="space-y-1 text-sm">
            {card.quality.missingFields.map((field) => (
              <li key={field}>{t("missingField", { field: label(field) })}</li>
            ))}
            {card.quality.doubtfulFields.map(({ field, reason }) => (
              <li key={field}>
                {t("doubtfulField", {
                  field: label(field),
                  reason: t("doubtReason", { value: reason }),
                })}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
