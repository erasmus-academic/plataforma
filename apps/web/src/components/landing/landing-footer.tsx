"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useRef } from "react";
import { Logotipo } from "../brand/logotipo";
import { ThemeToggle } from "../theme-toggle";
import {
  clamp01,
  lerp,
  type ScrollScrubContext,
  useScrollScrub,
} from "./use-scroll-motion";

const EXPLORE_LINKS = [
  { href: "#plataforma", labelKey: "navPlatform" },
  { href: "#recorrido", labelKey: "navJourney" },
  { href: "#principios", labelKey: "navPrinciples" },
] as const;

const ACCESS_LINKS = [
  { href: "/catalogo", labelKey: "navCatalogFull" },
  { href: "/entrar", labelKey: "navSignIn" },
  { href: "/registro", labelKey: "navSignUp" },
] as const;

export function LandingFooter() {
  const t = useTranslations("Home");
  const tCommon = useTranslations("Common");
  const footerRef = useRef<HTMLElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);

  const onFooterScroll = useCallback(
    (footer: HTMLElement, ctx: ScrollScrubContext) => {
      const inner = innerRef.current;
      const veil = veilRef.current;
      if (!inner || !veil) return;

      if (ctx.reducedMotion || ctx.viewportHeight <= 0) {
        inner.style.transform = "translate3d(0, 0, 0)";
        veil.style.opacity = "0";
        return;
      }

      const rect = footer.getBoundingClientRect();
      const entryProgress = clamp01(
        (ctx.viewportHeight - rect.top) /
          Math.max(Math.min(rect.height, ctx.viewportHeight), 1),
      );

      const translateY = lerp(-18, 0, entryProgress);
      const veilOpacity = entryProgress > 0 ? lerp(0.3, 0, entryProgress) : 0;

      inner.style.transform = `translate3d(0, ${translateY.toFixed(2)}%, 0)`;
      veil.style.opacity = veilOpacity.toFixed(3);
    },
    [],
  );

  useScrollScrub(footerRef, onFooterScroll);

  return (
    <footer
      ref={footerRef}
      data-dark-section="true"
      data-landing-footer="true"
      className="landing-dark-band relative z-20 flex min-h-[85svh] flex-col justify-between overflow-hidden border-t border-border"
    >
      <div
        ref={innerRef}
        className="mx-auto flex min-h-[85svh] w-full max-w-[1440px] flex-col justify-between px-5 pt-20 pb-10 will-change-transform sm:px-8 sm:pt-28 lg:px-10"
      >
        {/* Top editorial band: logotipo + large CTA with double diagonal arrow circle */}
        <div>
          <Link
            href="/"
            className="inline-flex items-center rounded-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            <Logotipo label={t("logoLabel")} className="h-9 w-auto" />
          </Link>

          <div className="mt-14 flex flex-col justify-between gap-10 lg:flex-row lg:items-end">
            <div className="max-w-3xl">
              <p className="font-mono text-xs uppercase tracking-[0.14em] text-gold-text">
                {t("footerEyebrow")}
              </p>
              <h2 className="mt-4 font-serif text-[clamp(34px,4.5vw,64px)] font-normal leading-[1.04] tracking-[-0.02em] text-foreground">
                {t("footerHeading")}
              </h2>
            </div>

            <Link
              href="/registro"
              aria-label={t("footerCtaLabel")}
              className="group relative inline-flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border-strong bg-burgundy text-on-burgundy transition-colors duration-300 hover:border-accent-text hover:bg-burgundy-hover focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring sm:h-28 sm:w-28"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
                className="h-7 w-7 motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)] motion-safe:group-hover:translate-x-[150%] motion-safe:group-hover:-translate-y-[150%]"
              >
                <path
                  d="M7 17L17 7M17 7H9M17 7V15"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
                className="absolute h-7 w-7 -translate-x-[150%] translate-y-[150%] motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)] motion-safe:group-hover:translate-x-0 motion-safe:group-hover:translate-y-0"
              >
                <path
                  d="M7 17L17 7M17 7H9M17 7V15"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </Link>
          </div>
        </div>

        {/* Middle navigation & theme switcher */}
        <div className="mt-16 grid grid-cols-1 gap-10 border-t border-border py-12 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <p className="font-mono text-xs uppercase tracking-[0.12em] text-gold-text">
              {t("footerColExplore")}
            </p>
            <ul className="mt-4 flex flex-col gap-3">
              {EXPLORE_LINKS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="rounded-sm text-sm text-ink-2 transition-colors hover:text-accent-text focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                  >
                    {t(item.labelKey)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-4">
            <p className="font-mono text-xs uppercase tracking-[0.12em] text-gold-text">
              {t("footerColAccess")}
            </p>
            <ul className="mt-4 flex flex-col gap-3">
              {ACCESS_LINKS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="rounded-sm text-sm text-ink-2 transition-colors hover:text-accent-text focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                  >
                    {t(item.labelKey)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="sm:col-span-2 lg:col-span-4 lg:flex lg:justify-end">
            <ThemeToggle compact />
          </div>
        </div>

        {/* Bottom mandatory academic notice */}
        <div className="flex flex-col justify-between gap-4 border-t border-border pt-6 sm:flex-row sm:items-center">
          <p className="text-xs font-medium text-ink-2">{t("disclaimer")}</p>
          <p className="text-xs text-ink-muted">
            {tCommon("appName")} · {t("footerProductNote")}
          </p>
        </div>
      </div>

      {/* Curtain scrub veil (flat solid colour, zero gradient) */}
      <div
        ref={veilRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-background opacity-0 will-change-[opacity]"
      />
    </footer>
  );
}
