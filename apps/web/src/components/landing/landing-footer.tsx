"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import { Logotipo } from "../brand/logotipo";
import { ThemeToggle } from "../theme-toggle";
import { LANDING_MOTION } from "./landing-media";
import { RevealLine } from "./reveal-line";
import {
  clamp01,
  lerp,
  type ScrollScrubContext,
  useIsEditorialDesktop,
  usePrefersReducedMotion,
  useRevealOnce,
  useScrollScrub,
} from "./use-scroll-motion";

const EXPLORE_LINKS = [
  { href: "#recorrido", labelKey: "navJourney" },
  { href: "#plataforma", labelKey: "navPlatform" },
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
  const isDesktop = useIsEditorialDesktop();
  const reducedMotion = usePrefersReducedMotion();

  const footerRef = useRef<HTMLElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const dividerRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const ioRevealed = useRevealOnce(headingRef);
  const [curtainRevealed, setCurtainRevealed] = useState(false);

  const onFooterScroll = useCallback(
    (footer: HTMLElement, ctx: ScrollScrubContext) => {
      const inner = innerRef.current;
      const divider = dividerRef.current;
      if (!inner) return;

      const desktopNow = ctx.viewportWidth >= LANDING_MOTION.desktopMinWidthPx;
      if (ctx.reducedMotion || !desktopNow || ctx.viewportHeight <= 0) {
        inner.style.transform = "none";
        if (divider) divider.style.transform = "scaleX(1)";
        return;
      }

      const mainEl = document.querySelector<HTMLElement>("[data-landing-main]");
      const footerHeight = Math.max(
        Math.min(footer.offsetHeight, ctx.viewportHeight),
        1,
      );

      let entryProgress: number;
      if (mainEl) {
        const mainBottom =
          mainEl.getBoundingClientRect().bottom + ctx.scrollDelta;
        entryProgress = clamp01(
          (ctx.viewportHeight - mainBottom) / footerHeight,
        );
      } else {
        const rect = footer.getBoundingClientRect();
        entryProgress = clamp01(
          (ctx.viewportHeight - (rect.top + ctx.scrollDelta)) / footerHeight,
        );
      }

      // Dramatic curtain reveal keeping opacity strictly 1 for WCAG AA axe-core compliance.
      const translateY = lerp(-18, 0, entryProgress);
      const scale = lerp(0.96, 1, entryProgress);
      inner.style.transform = `translate3d(0, ${translateY.toFixed(2)}%, 0) scale(${scale.toFixed(4)})`;

      if (divider) {
        const lineProgress = clamp01((entryProgress - 0.12) / 0.72);
        divider.style.transform = `scaleX(${lineProgress.toFixed(3)})`;
      }

      if (entryProgress >= 0.22) {
        setCurtainRevealed(true);
      }
    },
    [],
  );

  useScrollScrub(footerRef, onFooterScroll);

  const headingRevealed =
    reducedMotion || !isDesktop ? ioRevealed : curtainRevealed;

  return (
    <footer
      ref={footerRef}
      data-landing-footer="true"
      className={cn(
        "flex flex-col justify-between overflow-hidden border-t border-border-strong bg-stone text-foreground",
        reducedMotion
          ? "relative z-20 min-h-[85svh]"
          : "relative z-20 min-h-[85svh] lg:sticky lg:bottom-0 lg:z-10 lg:min-h-[92svh]",
      )}
    >
      <div
        ref={innerRef}
        className="mx-auto flex min-h-[85svh] w-full max-w-[1440px] flex-col justify-between px-5 pt-20 pb-10 will-change-transform sm:px-8 sm:pt-28 lg:min-h-[92svh] lg:px-10"
      >
        {/* Top editorial band: logotipo + large CTA with double diagonal arrow circle */}
        <div>
          <Link
            href="/"
            className="inline-flex items-center rounded-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            <Logotipo label={t("logoLabel")} className="h-9 w-auto" />
          </Link>

          <div className="mt-12 flex flex-col justify-between gap-10 lg:flex-row lg:items-end">
            <div className="max-w-3xl">
              <p className="font-mono text-xs uppercase tracking-[0.14em] text-accent-text">
                <RevealLine revealed={headingRevealed} delayMs={0}>
                  {t("footerEyebrow")}
                </RevealLine>
              </p>
              <h2
                ref={headingRef}
                className="mt-4 font-serif text-[clamp(34px,4.5vw,64px)] font-normal leading-[1.04] tracking-[-0.02em] text-foreground"
              >
                <RevealLine revealed={headingRevealed} delayMs={90}>
                  {t("footerHeading")}
                </RevealLine>
              </h2>
            </div>

            <Link
              href="/registro"
              aria-label={t("footerCtaLabel")}
              className="group relative inline-flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full border border-burgundy bg-burgundy text-on-burgundy transition-colors duration-300 hover:border-burgundy-hover hover:bg-burgundy-hover focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring sm:h-28 sm:w-28"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
                className="h-7 w-7 motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)] motion-safe:group-hover:translate-x-[260%] motion-safe:group-hover:-translate-y-[260%]"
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
                className="absolute h-7 w-7 -translate-x-[260%] translate-y-[260%] motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)] motion-safe:group-hover:translate-x-0 motion-safe:group-hover:translate-y-0"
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

        {/* Animated horizontal rule + middle 3 columns (4 + 4 + 4): Explorar | Acceso | Tema */}
        <div className="mt-16">
          <div
            ref={dividerRef}
            aria-hidden="true"
            className="h-px w-full origin-left bg-border-strong will-change-transform"
          />
          <div className="grid grid-cols-1 gap-10 py-12 sm:grid-cols-2 lg:grid-cols-12">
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

            <div className="sm:col-span-2 lg:col-span-4 lg:flex lg:flex-col lg:items-end">
              <ThemeToggle compact />
              <p className="mt-3 max-w-xs text-xs leading-relaxed text-muted-foreground lg:text-right">
                {t("footerThemeNote")}
              </p>
            </div>
          </div>
        </div>

        {/* Bottom legal bar: copyright + mandatory academic notice + open-archive photo credit */}
        <div className="flex flex-col justify-between gap-3 border-t border-border-strong pt-6 lg:flex-row lg:items-center">
          <p className="text-xs text-ink-2">
            © 2026 {tCommon("appName")} · {t("footerProductNote")}
          </p>
          <p className="text-xs font-medium text-foreground">
            {t("disclaimer")}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("footerPhotoCredit")}
          </p>
        </div>
      </div>
    </footer>
  );
}
