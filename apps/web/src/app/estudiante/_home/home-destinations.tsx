import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { CSSProperties } from "react";
import { Button } from "../../../components/ui/button";
import {
  type Balance,
  type BalanceSegment,
  balanceFor,
  type DestinationTab,
  destinationTabs,
  formatBalanceCredits,
  type SegmentKind,
} from "./destinations";
import { formatCredits } from "./hero";
import type { StudentHome } from "./types";

const ANALYSIS_HREF = "/estudiante/analisis";

/** Fill of each segment (canvas InicioV2): solid, hatched or dashed outline. */
const SEGMENT_FILL: Record<SegmentKind, CSSProperties> = {
  recomendada: { background: "var(--status-recommended-bar)" },
  condicional: { background: "var(--status-conditional-bar)" },
  sin_evaluar: {
    border: "1px solid var(--status-not-evaluated-bar)",
    background:
      "repeating-linear-gradient(135deg, var(--status-not-evaluated-bar) 0 1.5px, transparent 1.5px 5px)",
  },
  sin_cubrir: { border: "1px dashed var(--status-not-evaluated-bar)" },
};

const linkClass =
  "rounded-sm text-[13px] font-medium text-accent-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

async function Tab({ tab }: { tab: DestinationTab }) {
  const t = await getTranslations("StudentHomeDestinations");
  const m = tab.metric;
  return (
    <li>
      <Link
        href={tab.href}
        scroll={false}
        aria-current={tab.current ? "true" : undefined}
        className="flex h-full min-h-11 flex-col items-start justify-center rounded-[7px] border border-transparent px-3.5 py-1 text-left transition-colors hover:bg-surface/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[current=true]:border-border aria-[current=true]:bg-surface aria-[current=true]:shadow-[0_1px_0_rgb(22_22_24/0.05)]"
      >
        <span className="text-sm font-semibold text-foreground">
          {tab.name}
        </span>
        {m.kind === "resultado" ? (
          <>
            <span
              aria-hidden="true"
              className={`font-mono text-xs [font-variant-numeric:tabular-nums] ${m.review ? "text-status-needs-review" : "text-muted-foreground"}`}
            >
              {t("metricResultado", {
                recommended: formatCredits(m.recommended),
                total: formatCredits(m.total),
                review: String(m.review),
              })}
            </span>
            <span className="sr-only">
              {t("metricResultadoSr", {
                recommended: formatCredits(m.recommended),
                total: formatCredits(m.total),
                review: String(m.review),
              })}
            </span>
          </>
        ) : (
          <span className="font-mono text-xs text-muted-foreground">
            {t(`metric_${m.kind}`)}
          </span>
        )}
      </Link>
    </li>
  );
}

function Swatch({ kind }: { kind: SegmentKind }) {
  return (
    <span
      aria-hidden="true"
      className="box-border size-3 shrink-0 rounded-[3px]"
      style={SEGMENT_FILL[kind]}
    />
  );
}

function Bar({
  segments,
  label,
}: {
  segments: BalanceSegment[];
  label: string;
}) {
  return (
    <div role="img" aria-label={label} className="flex h-3 gap-[3px]">
      {segments.map((s) => (
        <div
          key={s.kind}
          className="box-border min-w-0 first:rounded-l-md last:rounded-r-md"
          style={{ flex: `${s.weight} 1 0px`, ...SEGMENT_FILL[s.kind] }}
        />
      ))}
    </div>
  );
}

async function BalanceBody({
  balance,
  system,
}: {
  balance: Balance;
  system: string;
}) {
  const t = await getTranslations("StudentHomeDestinations");
  switch (balance.kind) {
    case "resultado": {
      const items = balance.segments.map((s) => ({
        ...s,
        value: formatBalanceCredits(s.credits),
        label: t(`segment_${s.kind}`),
      }));
      return (
        <div className="flex flex-col gap-2.5">
          <Bar
            segments={balance.segments}
            label={items
              .map((s) =>
                t("segmentSr", { credits: s.value, system, label: s.label }),
              )
              .join(", ")}
          />
          <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px]">
            {items.map((s) => (
              <li key={s.kind} className="inline-flex items-center gap-[7px]">
                <Swatch kind={s.kind} />
                <b className="font-mono font-semibold [font-variant-numeric:tabular-nums]">
                  {s.value}
                </b>
                <span className="text-ink-2">{s.label}</span>
              </li>
            ))}
          </ul>
          {balance.partial ? (
            <p className="text-[13px] text-muted-foreground">
              {t("partialNote")}
            </p>
          ) : null}
        </div>
      );
    }
    case "analizando":
      return (
        <div role="status" className="flex flex-col gap-2.5">
          <div className="h-3 rounded-md bg-stone motion-safe:animate-pulse" />
          <p className="text-[13px] text-muted-foreground">
            {t("analizando", { destination: balance.destination })}
          </p>
        </div>
      );
    case "fallido":
    case "sin_analisis":
      return (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-pretty text-ink-2">
            {balance.kind === "fallido"
              ? t("fallido", { destination: balance.destination })
              : t("sin_analisis", { coverage: balance.coverage })}
          </p>
          <Button asChild className="min-h-10 rounded-md px-4">
            <Link href={ANALYSIS_HREF}>
              {balance.kind === "fallido"
                ? t("fallidoCta")
                : t("sin_analisisCta", { destination: balance.destination })}
            </Link>
          </Button>
        </div>
      );
  }
}

/**
 * Block 3 of the student home (M6-04): the only place where the destination
 * in focus changes, and its credits as one stacked bar (ficha, section 5.4).
 * Conditional, not evaluated and uncovered credits are never merged.
 */
export async function HomeDestinations({ home }: { home: StudentHome }) {
  const balance = balanceFor(home);
  if (home.state !== "en_marcha" || !balance) return null;
  const t = await getTranslations("StudentHomeDestinations");
  const tabs = destinationTabs(home);
  const focus = home.destinations.find(
    (d) => d.institutionId === home.focus.destinationId,
  );
  const system = focus?.totals?.system || home.origin?.creditsSystem || "";
  return (
    <section aria-labelledby="balanza" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={t("tabsLabel")} className="w-full sm:w-auto">
          <ul className="grid grid-cols-2 gap-1 rounded-md bg-stone p-1 sm:flex sm:flex-wrap">
            {tabs.map((tab) => (
              <Tab key={tab.id} tab={tab} />
            ))}
          </ul>
        </nav>
        <Link
          href="/estudiante/comparar"
          className={`inline-flex min-h-6 items-center gap-1 ${linkClass}`}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            aria-hidden="true"
            className="shrink-0"
          >
            <path
              d="M6 1v10M1 6h10"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          {t("addDestination")}
        </Link>
      </div>

      <div className="flex flex-col gap-3.5 rounded-lg border bg-surface px-6 py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h2
            id="balanza"
            className="font-serif text-xl font-semibold text-foreground [font-variant-numeric:lining-nums]"
          >
            {t("title", { destination: balance.destination })}
          </h2>
          {balance.kind === "resultado" ? (
            <dl className="flex flex-wrap gap-x-[18px] gap-y-1 font-mono text-[13px] text-ink-2 [font-variant-numeric:tabular-nums]">
              <div className="flex gap-1.5">
                <dt>{t("origin")}</dt>
                <dd className="font-semibold text-foreground">
                  {formatBalanceCredits(balance.origin)}
                </dd>
              </div>
              <div className="flex gap-1.5">
                <dt>{t("destinationCredits")}</dt>
                <dd className="font-semibold text-foreground">
                  {formatBalanceCredits(balance.destinationCredits)}
                </dd>
              </div>
              <div className="flex gap-1.5">
                <dt>{t("difference")}</dt>
                <dd className="font-semibold text-foreground">
                  {t("differenceValue", {
                    sign: balance.difference.sign,
                    value: formatBalanceCredits(balance.difference.value),
                  })}
                </dd>
              </div>
            </dl>
          ) : null}
        </div>
        <BalanceBody balance={balance} system={system} />
      </div>
    </section>
  );
}
