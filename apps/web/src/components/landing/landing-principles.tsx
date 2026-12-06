"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import { type HomeMessageKey, LANDING_MOTION } from "./landing-media";
import { RevealLine } from "./reveal-line";
import { usePrefersReducedMotion, useRevealOnce } from "./use-scroll-motion";

const PRINCIPLES = [
  {
    index: "01",
    tagKey: "principle1Tag",
    titleKey: "principle1Title",
    bodyKey: "principle1Body",
  },
  {
    index: "02",
    tagKey: "principle2Tag",
    titleKey: "principle2Title",
    bodyKey: "principle2Body",
  },
  {
    index: "03",
    tagKey: "principle3Tag",
    titleKey: "principle3Title",
    bodyKey: "principle3Body",
  },
] as const satisfies readonly {
  index: string;
  tagKey: HomeMessageKey;
  titleKey: HomeMessageKey;
  bodyKey: HomeMessageKey;
}[];

interface PrincipleState {
  activeIndex: number;
  direction: 1 | -1;
  switchCount: number;
}

export function LandingPrinciples() {
  const t = useTranslations("Home");
  const reducedMotion = usePrefersReducedMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const headingRevealed = useRevealOnce(sectionRef);

  const [state, setState] = useState<PrincipleState>({
    activeIndex: 0,
    direction: 1,
    switchCount: 0,
  });
  const [pausedByInteraction, setPausedByInteraction] = useState(false);

  const showPrevious = useCallback(() => {
    setState((prev) => ({
      activeIndex:
        (prev.activeIndex - 1 + PRINCIPLES.length) % PRINCIPLES.length,
      direction: -1,
      switchCount: prev.switchCount + 1,
    }));
  }, []);

  const showNext = useCallback(() => {
    setState((prev) => ({
      activeIndex: (prev.activeIndex + 1) % PRINCIPLES.length,
      direction: 1,
      switchCount: prev.switchCount + 1,
    }));
  }, []);

  const autoplayPaused = reducedMotion || pausedByInteraction;

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const pause = () => setPausedByInteraction(true);
    const resume = () => setPausedByInteraction(false);
    section.addEventListener("mouseenter", pause);
    section.addEventListener("mouseleave", resume);
    section.addEventListener("focusin", pause);
    section.addEventListener("focusout", resume);
    return () => {
      section.removeEventListener("mouseenter", pause);
      section.removeEventListener("mouseleave", resume);
      section.removeEventListener("focusin", pause);
      section.removeEventListener("focusout", resume);
    };
  }, []);

  useEffect(() => {
    if (autoplayPaused) return;
    const nextIndex = (state.activeIndex + 1) % PRINCIPLES.length;
    const timer = window.setTimeout(() => {
      setState((prev) => ({
        activeIndex: nextIndex,
        direction: 1,
        switchCount: prev.switchCount + 1,
      }));
    }, LANDING_MOTION.principlesAutoAdvanceMs);
    return () => window.clearTimeout(timer);
  }, [autoplayPaused, state.activeIndex]);

  const current = PRINCIPLES[state.activeIndex] ?? PRINCIPLES[0];
  const progressFraction = (state.activeIndex + 1) / PRINCIPLES.length;
  const enterAnimClass =
    state.switchCount > 0 && !reducedMotion
      ? state.direction === 1
        ? "landing-principle-enter-up"
        : "landing-principle-enter-down"
      : undefined;

  return (
    <section
      ref={sectionRef}
      id="principios"
      className="relative z-20 bg-stone py-24 text-foreground sm:py-32 lg:py-36"
    >
      <div className="mx-auto w-full max-w-[1440px] px-5 sm:px-8 lg:px-10">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-8">
          {/* Left column: section label & context */}
          <div className="flex flex-col justify-between gap-6 lg:col-span-3">
            <div className="flex flex-col gap-4">
              <p className="font-mono text-xs uppercase tracking-[0.12em] text-gold-text">
                <RevealLine revealed={headingRevealed} delayMs={0}>
                  {t("principlesLabel")}
                </RevealLine>
              </p>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t("principlesIntro")}
              </p>
            </div>

            <Link
              href="/catalogo"
              className="self-start rounded-sm border-b border-border-strong pb-0.5 text-xs font-medium text-accent-text transition-colors hover:border-accent-hover hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              {t("principlesCatalogLink")}
            </Link>
          </div>

          {/* Right column: animated 01 — 03 editorial index */}
          <div className="flex flex-col gap-8 lg:col-span-8 lg:col-start-5">
            <div className="flex items-center justify-between gap-4 border-b border-border-strong pb-5">
              <p className="font-mono text-xs tracking-[0.14em] text-muted-foreground">
                <span className="inline-block overflow-hidden align-bottom">
                  <span
                    key={`idx-${current.index}-${state.switchCount}`}
                    className={cn(
                      "inline-block text-foreground",
                      enterAnimClass,
                    )}
                  >
                    {current.index}
                  </span>
                </span>{" "}
                — 03
              </p>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={showPrevious}
                  aria-label={t("principlesPrev")}
                  className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-border-strong bg-background text-foreground transition-colors hover:border-burgundy hover:bg-stone focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 14 14"
                    fill="none"
                    aria-hidden="true"
                    className="h-3.5 w-3.5"
                  >
                    <path
                      d="M11.5 7H2.5M2.5 7L6.5 3M2.5 7L6.5 11"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={showNext}
                  aria-label={t("principlesNext")}
                  className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-border-strong bg-background text-foreground transition-colors hover:border-burgundy hover:bg-stone focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 14 14"
                    fill="none"
                    aria-hidden="true"
                    className="h-3.5 w-3.5"
                  >
                    <path
                      d="M2.5 7H11.5M11.5 7L7.5 3M11.5 7L7.5 11"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </div>
            </div>

            <div
              aria-live="polite"
              className="min-h-[210px] overflow-hidden sm:min-h-[190px]"
            >
              <div
                key={`body-${current.index}-${state.switchCount}`}
                className={enterAnimClass}
              >
                <p className="font-mono text-xs uppercase tracking-[0.1em] text-gold-text">
                  {t(current.tagKey)}
                </p>
                <h2 className="mt-4 font-serif text-[clamp(26px,2.8vw,36px)] font-normal leading-[1.2] tracking-[-0.015em] text-foreground">
                  {state.switchCount === 0 ? (
                    <RevealLine revealed={headingRevealed} delayMs={90}>
                      {t(current.titleKey)}
                    </RevealLine>
                  ) : (
                    t(current.titleKey)
                  )}
                </h2>
                <p className="mt-5 max-w-2xl text-md leading-relaxed text-ink-2">
                  {t(current.bodyKey)}
                </p>
              </div>
            </div>

            {/* 1px fluid burgundy progress rule */}
            <div
              role="progressbar"
              aria-label={t("principlesProgressLabel")}
              aria-valuemin={1}
              aria-valuemax={PRINCIPLES.length}
              aria-valuenow={state.activeIndex + 1}
              className="h-px w-full overflow-hidden bg-border-strong"
            >
              {reducedMotion ? (
                <div
                  className="h-px w-full origin-left bg-burgundy"
                  style={{ transform: `scaleX(${progressFraction})` }}
                />
              ) : (
                <div
                  key={`${state.activeIndex}-${state.switchCount}-${autoplayPaused ? "p" : "r"}`}
                  className="landing-hero-progress-bar h-px w-full bg-burgundy"
                  style={{
                    animationDuration: `${LANDING_MOTION.principlesAutoAdvanceMs}ms`,
                    animationPlayState: autoplayPaused ? "paused" : "running",
                  }}
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <p className="text-xs font-medium text-ink-2">
                {t("disclaimer")}
              </p>
              <span className="font-mono text-xs text-muted-foreground">
                {t("unofficialMark")}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
