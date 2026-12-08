import { getTranslations } from "next-intl/server";
import { ageOf, formatAge } from "./freshness";

const fullDate = new Intl.DateTimeFormat("es", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Europe/Madrid",
});

/**
 * «Analizado hace 2 horas» (M6-04 polish): how old the analysis in view is,
 * with the exact date and time in Madrid as its machine-readable value.
 */
export async function AnalyzedAt({
  at,
  now,
  className = "",
}: {
  at: string;
  now: Date;
  className?: string;
}) {
  const t = await getTranslations("StudentHome");
  const ago = formatAge(ageOf(at, now));
  const time = Date.parse(at);
  if (Number.isNaN(time)) return null;
  const exact = fullDate.format(time);
  return (
    <p className={`text-xs text-muted-foreground ${className}`}>
      <time dateTime={at} title={exact}>
        {ago ? t("analyzedAgo", { ago }) : t("analyzedNow")}
      </time>
    </p>
  );
}
