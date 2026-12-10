import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { publicSourceLink } from "../../../equipo/source-link";
import { formatCredits } from "../../_home/hero";
import { HomeInteractions } from "../../_home/home-interactions";
import { EvidenceRegion } from "../../_home/matrix-keyboard";
import { STATUS_TEXT, StatusIcon } from "../../_home/status-icon";
import {
  BlockList,
  DETAIL_HEADING_ID,
  DetailFocus,
} from "../../analisis/_motor/block-list-keys";
import { ReanalyzeButton } from "../../analisis/_motor/reanalyze-button";
import { DestinationInterestToggle } from "../destination-interest-toggle";
import {
  EXPLORER_FILTERS,
  EXPLORER_SORTS,
  type ExplorerRow,
  type ExplorerStatus,
  type ExplorerView,
  explorerHref,
} from "./explorer";

/**
 * The Explorer (M6-10, blocks 1–2; canvas Explorador): search, filters and
 * order as links (the URL holds the state, so it works without JavaScript),
 * one card per destination and the selected destination in detail.
 */

const STATUS: Record<
  ExplorerStatus,
  { icon: Parameters<typeof StatusIcon>[0]["status"]; text: string }
> = {
  disponible: { icon: "recomendada", text: STATUS_TEXT.recomendada },
  con_datos_por_confirmar: {
    icon: "condicional",
    text: STATUS_TEXT.condicional,
  },
  sin_normas_verificables: {
    icon: "sin_evaluar",
    text: STATUS_TEXT.sin_evaluar,
  },
  sin_guias: { icon: "sin_cubrir", text: STATUS_TEXT.sin_cubrir },
  sin_candidatas_por_norma: { icon: "fallido", text: STATUS_TEXT.fallido },
  sin_oferta: { icon: "sin_analisis", text: STATUS_TEXT.sin_analisis },
};

const chip =
  "inline-flex min-h-9 items-center rounded-full border px-3.5 text-[13px] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

const linkClass =
  "rounded-sm font-medium text-accent-text underline underline-offset-2 hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

async function Status({ status }: { status: ExplorerStatus }) {
  const t = await getTranslations("StudentExplorer");
  const s = STATUS[status];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 text-[12.5px] font-medium ${s.text}`}
    >
      <StatusIcon status={s.icon} size={12} />
      {t("status", { value: status })}
    </span>
  );
}

async function Figure({ row }: { row: ExplorerRow }) {
  const t = await getTranslations("StudentExplorer");
  const a = row.analysis;
  if (a.kind === "resultado") {
    const ratio = Math.min(
      1,
      Math.max(0, Number(a.recommended) / Math.max(Number(a.total), 1)),
    );
    return (
      <span className="flex min-w-[9rem] flex-col gap-1">
        <span className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
          {t("recommended")}
          <span className="font-mono text-[13px] text-foreground [font-variant-numeric:tabular-nums]">
            {t("figure", {
              recommended: formatCredits(a.recommended),
              total: formatCredits(a.total),
              system: a.system,
            })}
          </span>
        </span>
        <span
          aria-hidden="true"
          className="h-1.5 overflow-hidden rounded-full bg-stone"
        >
          <span
            className="block h-full rounded-full bg-burgundy"
            style={{ width: `${Math.round(ratio * 100)}%` }}
          />
        </span>
      </span>
    );
  }
  return (
    <span className="text-xs text-muted-foreground">
      {t("analysis", { kind: a.kind })}
    </span>
  );
}

async function Card({ row }: { row: ExplorerRow }) {
  const t = await getTranslations("StudentExplorer");
  const meta = [
    t("places", { count: row.places }),
    row.months ? t("months", { months: row.months }) : null,
    row.languages.length ? row.languages.join(" / ") : null,
  ].filter(Boolean);
  return (
    <li
      className={`flex items-start gap-1 rounded-[14px] border bg-surface py-3 pr-4 pl-1.5 ${row.selected ? "border-burgundy shadow-[inset_3px_0_0_var(--color-burgundy)]" : ""}`}
    >
      <DestinationInterestToggle
        destinationInstitutionId={row.id}
        offerId={row.offerId}
        interestId={row.interestId}
        appearance="bookmark"
        destination={row.name}
      />
      <Link
        href={row.href}
        scroll={false}
        data-destination-row=""
        data-block-row=""
        data-select=""
        data-sheet=""
        aria-current={row.selected ? "true" : undefined}
        className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-5 gap-y-2 rounded-md py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span className="flex min-w-0 flex-[1_1_220px] flex-col gap-0.5">
          <span className="text-[15px] leading-[1.3] font-semibold text-foreground">
            {row.name}
          </span>
          <span className="font-mono text-[11px] tracking-[0.06em] text-muted-foreground uppercase">
            {row.country} · {row.code}
          </span>
          {meta.length ? (
            <span className="text-[12.5px] text-ink-2">{meta.join(" · ")}</span>
          ) : null}
        </span>
        <span className="flex flex-[0_1_180px] flex-col gap-1">
          <Figure row={row} />
          {row.coverage ? (
            <span className="text-xs text-muted-foreground">
              {t("guides", {
                withContents: row.coverage.withContents,
                total: row.coverage.total,
              })}
            </span>
          ) : null}
        </span>
        <Status status={row.status} />
      </Link>
    </li>
  );
}

const fullDate = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const day = (iso: string) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : fullDate.format(d);
};

async function Detail({ row }: { row: ExplorerRow }) {
  const t = await getTranslations("StudentExplorer");
  const tc = await getTranslations("StudentComparison");
  const te = await getTranslations("StudentHomeEvidence");
  const a = row.analysis;
  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-[0.08em] text-gold-text uppercase">
          {t("selected")}
        </span>
        <h2
          id={DETAIL_HEADING_ID}
          tabIndex={-1}
          className="scroll-mt-6 font-serif text-[22px] leading-[1.2] font-semibold text-foreground focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {row.name}
        </h2>
        <span className="text-[13px] text-muted-foreground">{row.country}</span>
        <Status status={row.status} />
        {row.notice ? (
          <p className="text-[12.5px] text-pretty text-ink-2">{row.notice}</p>
        ) : null}
      </div>
      <dl className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px]">
        <dt className="text-muted-foreground">{t("placesLabel")}</dt>
        <dd>
          {row.status === "sin_oferta"
            ? t("noOffer")
            : t("places", { count: row.places })}
        </dd>
        {row.months ? (
          <>
            <dt className="text-muted-foreground">{t("monthsLabel")}</dt>
            <dd>{t("months", { months: row.months })}</dd>
          </>
        ) : null}
        {row.languages.length || row.languageRequirement ? (
          <>
            <dt className="text-muted-foreground">{t("languageLabel")}</dt>
            <dd>
              {[row.languages.join(" / "), row.languageRequirement]
                .filter(Boolean)
                .join(" · ")}
            </dd>
          </>
        ) : null}
        {row.period ? (
          <>
            <dt className="text-muted-foreground">{t("periodLabel")}</dt>
            <dd>{tc("compatibilityStatus", { value: row.period })}</dd>
          </>
        ) : null}
        {row.languageFit ? (
          <>
            <dt className="text-muted-foreground">{t("languageFitLabel")}</dt>
            <dd>{tc("compatibilityStatus", { value: row.languageFit })}</dd>
          </>
        ) : null}
        {row.coverage ? (
          <>
            <dt className="text-muted-foreground">{t("guidesLabel")}</dt>
            <dd>
              {t("guides", {
                withContents: row.coverage.withContents,
                total: row.coverage.total,
              })}
            </dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">{t("recommendedLabel")}</dt>
        <dd>
          {a.kind === "resultado"
            ? t("figureLong", {
                recommended: formatCredits(a.recommended),
                total: formatCredits(a.total),
                system: a.system,
              })
            : t("analysis", { kind: a.kind })}
        </dd>
        {row.candidates ? (
          <>
            <dt className="text-muted-foreground">{t("candidatesLabel")}</dt>
            <dd className="flex flex-col gap-0.5">
              <span>
                {t("candidates", { total: row.candidates.total })}
                {row.candidates.total > 0
                  ? ` (${t("candidatesSplit", {
                      total: row.candidates.total,
                      confirmed: row.candidates.confirmed,
                      unconfirmed: row.candidates.unconfirmed,
                    })})`
                  : null}
              </span>
              {row.candidates.excluded > 0 ? (
                <span className="text-muted-foreground">
                  {t("excluded", { count: row.candidates.excluded })}
                </span>
              ) : null}
            </dd>
          </>
        ) : null}
        {row.priority !== null ? (
          <>
            <dt className="text-muted-foreground">{t("priorityLabel")}</dt>
            <dd>{row.priority}</dd>
          </>
        ) : null}
      </dl>

      {row.rules.length ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="font-mono text-xs font-normal tracking-[0.08em] text-gold-text uppercase">
            {t("rulesTitle")}
          </h3>
          <ul className="flex flex-col gap-2.5 text-[13px]">
            {row.rules.map((r) => {
              const href = publicSourceLink(r.sourceUrl);
              return (
                <li key={r.key} className="flex flex-col gap-0.5">
                  <span className="font-medium text-foreground">
                    {t("rule", { dimension: r.dimension, verdict: r.verdict })}
                  </span>
                  {r.sourceQuote ? (
                    <q className="text-pretty text-ink-2 [quotes:'«'_'»']">
                      {r.sourceQuote}
                    </q>
                  ) : null}
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${linkClass} self-start text-xs`}
                    >
                      {t("ruleLink")}
                      <span className="sr-only">
                        {" "}
                        {t("ruleFor", { dimension: r.dimension })}{" "}
                        {te("externalHint")}
                      </span>
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {row.offers.length ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="font-mono text-xs font-normal tracking-[0.08em] text-gold-text uppercase">
            {t("offersTitle")}
          </h3>
          <ul className="flex flex-col gap-2 text-[13px]">
            {row.offers.map((o) => {
              const href = publicSourceLink(o.sourceUrl);
              return (
                <li key={o.offerId} className="flex flex-col gap-0.5">
                  <span className="text-foreground">
                    {t("offer", {
                      programme: o.programme,
                      call: o.call,
                      // «2026-27» → « (2026/27)», unless the call already says it.
                      year: o.call.includes(o.academicYear.replace("-", "/"))
                        ? ""
                        : ` (${o.academicYear.replace("-", "/")})`,
                      places: o.places,
                    })}
                  </span>
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${linkClass} self-start text-xs`}
                    >
                      {t("offerLink")}
                      <span className="sr-only"> {te("externalHint")}</span>
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {row.deadlines.length ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="font-mono text-xs font-normal tracking-[0.08em] text-gold-text uppercase">
            {t("deadlinesTitle")}
          </h3>
          <ul className="flex flex-col gap-2 text-[13px]">
            {row.deadlines.map((d) => {
              const href = publicSourceLink(d.sourceUrl);
              const dates =
                d.startsAt && d.endsAt
                  ? tc("deadlineRange", {
                      start: day(d.startsAt),
                      end: day(d.endsAt),
                    })
                  : d.startsAt
                    ? tc("deadlineFrom", { start: day(d.startsAt) })
                    : d.endsAt
                      ? tc("deadlineUntil", { end: day(d.endsAt) })
                      : null;
              return (
                <li key={d.key} className="flex flex-col gap-0.5">
                  <span className="font-medium text-foreground">{d.label}</span>
                  {dates ? <span className="text-ink-2">{dates}</span> : null}
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${linkClass} text-xs`}
                    >
                      {tc("deadlineSourceLink")}
                      <span className="sr-only"> {te("externalHint")}</span>
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {row.notes ? (
        <div className="flex flex-col gap-1 rounded-[10px] bg-background px-3.5 py-3">
          <h3 className="font-mono text-xs font-normal tracking-[0.08em] text-gold-text uppercase">
            {t("notesTitle")}
          </h3>
          <p className="text-[13px] text-pretty text-foreground">{row.notes}</p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-start gap-2">
        {a.kind === "sin_analisis" ? (
          row.status !== "sin_oferta" ? (
            <ReanalyzeButton
              destinationId={row.id}
              currentId={null}
              destination={row.name}
            />
          ) : null
        ) : (
          <Link
            href={a.href}
            className="inline-flex min-h-10 items-center rounded-[9px] bg-burgundy px-4 text-sm font-medium text-on-burgundy hover:bg-burgundy-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t("openMotor")}
          </Link>
        )}
        <DestinationInterestToggle
          destinationInstitutionId={row.id}
          offerId={row.offerId}
          interestId={row.interestId}
        />
      </div>
    </>
  );
}

export async function ExplorerViewSection({
  view,
  path,
  degree,
}: {
  view: ExplorerView;
  path: string;
  degree: string | null;
}) {
  const t = await getTranslations("StudentExplorer");
  const q = view.query;
  const toggle = (f: (typeof EXPLORER_FILTERS)[number]) =>
    explorerHref(path, q, {
      filters: q.filters.includes(f)
        ? q.filters.filter((x) => x !== f)
        : [...q.filters, f],
      selected: null,
    });
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2.5">
        <p className="font-mono text-xs tracking-[0.08em] text-gold-text uppercase">
          {t("route", {
            year: view.academicYear?.replace("-", "/") ?? "",
            count: view.offered,
            degree: degree ?? "",
            hasDegree: degree ? "yes" : "no",
          })}
        </p>
        <h1 className="font-serif text-[clamp(30px,3.2vw,42px)] leading-[1.12] font-semibold text-balance text-foreground">
          {t("title")}
        </h1>
        <p className="max-w-[62ch] text-[15px] text-pretty text-ink-2">
          {t("lede")}
        </p>
      </header>

      <div className="flex flex-col gap-3">
        <form
          method="get"
          action={path}
          aria-label={t("searchLabel")}
          className="flex max-w-xl gap-2"
        >
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-[10px] border bg-surface px-3 focus-within:outline-2 focus-within:outline-ring">
            <span className="sr-only">{t("searchLabel")}</span>
            <input
              type="search"
              name="q"
              defaultValue={q.q}
              placeholder={t("searchPlaceholder")}
              className="min-h-10 min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
          </label>
          {q.filters.length ? (
            <input type="hidden" name="filtro" value={q.filters.join(",")} />
          ) : null}
          {q.sort !== "recomendados" ? (
            <input type="hidden" name="orden" value={q.sort} />
          ) : null}
          <button
            type="submit"
            className="min-h-10 rounded-[10px] border bg-surface px-4 text-sm font-medium hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t("searchSubmit")}
          </button>
        </form>
        <nav aria-label={t("filtersLabel")}>
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {EXPLORER_FILTERS.map((f) => {
              const on = q.filters.includes(f);
              return (
                <li key={f} className="shrink-0">
                  <Link
                    href={toggle(f)}
                    scroll={false}
                    className={`${chip} ${on ? "border-burgundy bg-burgundy text-on-burgundy" : "bg-surface text-ink-2 hover:text-foreground"}`}
                  >
                    {on ? (
                      <span className="sr-only">{t("filterOn")} </span>
                    ) : null}
                    {t("filter", { value: f })}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>

      <HomeInteractions className="flex flex-wrap items-start gap-7">
        <section
          aria-labelledby="resultados"
          className="flex min-w-0 flex-[999_1_520px] flex-col gap-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2
              id="resultados"
              className="font-serif text-[20px] font-semibold text-foreground"
            >
              {t("count", { count: view.rows.length })}
            </h2>
            <nav
              aria-label={t("sortLabel")}
              className="flex flex-wrap items-center gap-1 text-[13px]"
            >
              <span className="text-muted-foreground">{t("sortPrefix")}</span>
              {EXPLORER_SORTS.map((s) => (
                <Link
                  key={s}
                  href={explorerHref(path, q, { sort: s, selected: null })}
                  scroll={false}
                  aria-current={q.sort === s ? "true" : undefined}
                  className="rounded-md px-2 py-1 text-ink-2 hover:text-foreground aria-[current=true]:bg-stone aria-[current=true]:font-medium aria-[current=true]:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {t("sort", { value: s })}
                </Link>
              ))}
            </nav>
          </div>
          {view.rows.length ? (
            <BlockList label={t("listLabel")} className="flex flex-col gap-2.5">
              {view.rows.map((row) => (
                <Card key={row.id} row={row} />
              ))}
            </BlockList>
          ) : (
            <div className="flex flex-col items-start gap-2 rounded-[14px] border border-dashed px-5 py-6 text-sm text-ink-2">
              <p>{t("empty")}</p>
              <Link href={path} className={linkClass}>
                {t("clearFilters")}
              </Link>
            </div>
          )}
        </section>
        {view.detail ? (
          <EvidenceRegion
            selection={view.detail.id}
            headingId={DETAIL_HEADING_ID}
            landmark="section"
            escapeTo="[data-block-row][aria-current='true']"
            className="home-evidence box-border min-w-0 flex-[1_1_320px] rounded-[14px] border bg-surface p-5 lg:sticky lg:top-6"
            innerClassName="flex flex-col gap-4"
          >
            <DetailFocus selection={view.detail.id} />
            <Detail row={view.detail} />
          </EvidenceRegion>
        ) : null}
      </HomeInteractions>
    </div>
  );
}
