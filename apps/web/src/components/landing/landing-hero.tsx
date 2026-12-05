"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import { EditorialButton } from "./editorial-button";
import { HERO_SLIDES, LANDING_MOTION } from "./landing-media";
import { LandingMediaFrame } from "./landing-media-frame";
import {
  clamp01,
  lerp,
  type ScrollScrubContext,
  usePrefersReducedMotion,
  useScrollScrub,
} from "./use-scroll-motion";

interface SlideTransitionState {
  currentIndex: number;
  previousIndex: number | null;
  direction: 1 | -1;
  transitionKey: number;
}

export function LandingHero() {
  const t = useTranslations("Home");
  const reducedMotion = usePrefersReducedMotion();

  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const parallaxRef = useRef<HTMLDivElement>(null);

  const [slideState, setSlideState] = useState<SlideTransitionState>({
    currentIndex: 0,
    previousIndex: null,
    direction: 1,
    transitionKey: 0,
  });
  const currentIndexRef = useRef(0);
  const [inTransition, setInTransition] = useState(false);
  const [pausedByInteraction, setPausedByInteraction] = useState(false);
  const [pausedManually, setPausedManually] = useState(false);

  const selectSlide = useCallback(
    (nextIndex: number) => {
      const normalized =
        ((nextIndex % HERO_SLIDES.length) + HERO_SLIDES.length) %
        HERO_SLIDES.length;
      if (normalized === currentIndexRef.current) return;
      currentIndexRef.current = normalized;

      setSlideState((prev) => {
        const direction: 1 | -1 =
          normalized > prev.currentIndex ||
          (prev.currentIndex === HERO_SLIDES.length - 1 && normalized === 0)
            ? 1
            : -1;
        return {
          currentIndex: normalized,
          previousIndex: prev.currentIndex,
          direction,
          transitionKey: prev.transitionKey + 1,
        };
      });
      if (!reducedMotion) {
        setInTransition(true);
      }
    },
    [reducedMotion],
  );

  useEffect(() => {
    if (!inTransition) return;
    const raf = window.requestAnimationFrame(() => {
      setInTransition(false);
    });
    const cleanup = window.setTimeout(() => {
      setSlideState((prev) => ({ ...prev, previousIndex: null }));
    }, LANDING_MOTION.heroTransitionMs);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(cleanup);
    };
  }, [inTransition]);

  const autoplayPaused = reducedMotion || pausedByInteraction || pausedManually;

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
    const timer = window.setTimeout(() => {
      selectSlide(slideState.currentIndex + 1);
    }, LANDING_MOTION.heroAutoAdvanceMs);
    return () => window.clearTimeout(timer);
  }, [autoplayPaused, selectSlide, slideState.currentIndex]);

  const onStageScroll = useCallback(
    (stage: HTMLDivElement, ctx: ScrollScrubContext) => {
      const parallaxEl = parallaxRef.current;
      if (!parallaxEl) return;

      if (ctx.reducedMotion || ctx.viewportHeight <= 0) {
        parallaxEl.style.transform = "translate3d(0, 0, 0)";
        return;
      }

      const rect = stage.getBoundingClientRect();
      const progress = clamp01(
        (ctx.viewportHeight - rect.top) /
          Math.max(ctx.viewportHeight + rect.height, 1),
      );
      const mediaShiftPercent = lerp(-10, 10, progress);
      parallaxEl.style.transform = `translate3d(0, ${mediaShiftPercent.toFixed(2)}%, 0)`;
    },
    [],
  );

  useScrollScrub(stageRef, onStageScroll);

  const activeSlide = HERO_SLIDES[slideState.currentIndex] ?? HERO_SLIDES[0];
  const previousSlide =
    slideState.previousIndex !== null
      ? (HERO_SLIDES[slideState.previousIndex] ?? null)
      : null;

  return (
    <section
      ref={sectionRef}
      className="relative w-full bg-background text-foreground"
    >
      {/* Upper luminous editorial typography block on cream paper */}
      <div className="mx-auto w-full max-w-[1440px] px-5 pt-[104px] pb-8 sm:px-8 md:pt-[116px] md:pb-10 lg:px-10">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-end lg:gap-8">
          <div className="lg:col-span-8">
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-accent-text">
              {t("heroMicroLabel")}
            </p>
            <h1 className="mt-4 font-serif text-[clamp(38px,4.8vw,64px)] font-normal leading-[1.03] tracking-[-0.02em] text-foreground">
              {t("heroHeadingLead")}{" "}
              <em className="italic text-accent-text">
                {t("heroHeadingAccent")}
              </em>
            </h1>
          </div>

          <div className="flex flex-col items-start gap-5 lg:col-span-4 lg:pb-1">
            <p className="text-base leading-relaxed text-ink-2">
              {t("heroSubtitle")}
            </p>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <EditorialButton
                href="/registro"
                label={t("heroPrimaryCta")}
                className="text-foreground"
              />
              <Link
                href="#plataforma"
                className="rounded-sm border-b border-border-strong pb-0.5 text-xs font-medium text-ink-2 transition-colors hover:border-accent-text hover:text-accent-text focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
              >
                {t("heroSecondaryCta")}
              </Link>
            </div>

            <p className="text-xs text-muted-foreground">{t("disclaimer")}</p>
          </div>
        </div>
      </div>

      {/* Protagonist full-brightness photographic stage (zero dark veil) */}
      <div className="mx-auto w-full max-w-[1480px] px-4 md:px-5">
        <div
          ref={stageRef}
          className="relative h-[62svh] min-h-[420px] max-h-[760px] w-full overflow-hidden border border-border bg-stone md:h-[72svh]"
        >
          <div
            ref={parallaxRef}
            className="pointer-events-none absolute inset-x-0 -top-[10%] h-[120%] will-change-transform"
          >
            {previousSlide && !reducedMotion && (
              <div
                className="absolute inset-0 overflow-hidden transition-transform duration-1000 ease-[cubic-bezier(0.76,0,0.24,1)]"
                style={{
                  transform: inTransition
                    ? "translate3d(0, 0, 0)"
                    : `translate3d(0, ${slideState.direction === 1 ? "-18%" : "18%"}, 0)`,
                }}
              >
                <LandingMediaFrame
                  src={previousSlide.src}
                  alt={t(previousSlide.altKey)}
                  variant={previousSlide.variant}
                  objectPosition={previousSlide.objectPosition}
                  decorative
                />
              </div>
            )}

            <div
              key={activeSlide.id}
              className={cn(
                "absolute inset-0 overflow-hidden",
                !reducedMotion &&
                  "transition-transform duration-1000 ease-[cubic-bezier(0.76,0,0.24,1)]",
              )}
              style={{
                transform:
                  inTransition && !reducedMotion
                    ? `translate3d(0, ${slideState.direction === 1 ? "100%" : "-100%"}, 0)`
                    : "translate3d(0, 0, 0)",
              }}
            >
              <div
                className={cn(
                  "h-full w-full",
                  !reducedMotion &&
                    "transition-transform duration-1000 ease-[cubic-bezier(0.76,0,0.24,1)]",
                )}
                style={{
                  transform:
                    inTransition && !reducedMotion
                      ? `translate3d(0, ${slideState.direction === 1 ? "-30%" : "30%"}, 0) scale(1.06)`
                      : "translate3d(0, 0, 0) scale(1)",
                }}
              >
                <LandingMediaFrame
                  src={activeSlide.src}
                  alt={t(activeSlide.altKey)}
                  variant={activeSlide.variant}
                  objectPosition={activeSlide.objectPosition}
                  priority={activeSlide.id === "hero-01"}
                />
              </div>
            </div>
          </div>

          {/* Click-to-advance backdrop (keyboard users use the scene selectors below) */}
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => selectSlide(slideState.currentIndex + 1)}
            className="absolute inset-0 z-[1] cursor-pointer border-0 bg-transparent p-0"
          />

          {/* Bottom 3px burgundy progress bar */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[3px] bg-background/60"
          >
            <div
              key={`${slideState.transitionKey}-${autoplayPaused ? "p" : "r"}`}
              className="landing-hero-progress-bar h-full w-full bg-burgundy"
              style={{
                animationDuration: `${LANDING_MOTION.heroAutoAdvanceMs}ms`,
                animationPlayState: autoplayPaused ? "paused" : "running",
              }}
            />
          </div>
        </div>
      </div>

      {/* Lower clean editorial strip on cream paper */}
      <div className="mx-auto w-full max-w-[1440px] px-5 pt-4 pb-8 sm:px-8 lg:px-10">
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:items-center lg:gap-6">
          {/* Left: 3 real photo mini-selectors */}
          <div className="flex items-center gap-4 lg:col-span-4">
            <span className="shrink-0 font-mono text-xs tracking-[0.12em] text-accent-text">
              {activeSlide.index} / 03
            </span>
            <div className="grid w-full max-w-[236px] grid-cols-3 gap-2">
              {HERO_SLIDES.map((slide, idx) => {
                const isActive = idx === slideState.currentIndex;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    aria-pressed={isActive}
                    aria-label={t("heroSelectorLabel", {
                      number: slide.index,
                      title: t(slide.titleKey),
                    })}
                    onClick={() => selectSlide(idx)}
                    className={cn(
                      "group relative aspect-[1.4] cursor-pointer overflow-hidden border bg-stone transition-all duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      isActive
                        ? "border-burgundy opacity-100"
                        : "border-border opacity-60 hover:opacity-100",
                    )}
                  >
                    <LandingMediaFrame
                      src={slide.src}
                      alt={t(slide.altKey)}
                      variant={slide.variant}
                      objectPosition={slide.objectPosition}
                      decorative
                      imgClassName="transition-transform duration-500 group-hover:scale-105"
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Center: editorial caption for active scene */}
          <div className="flex flex-col gap-0.5 lg:col-span-4">
            <p className="text-xs font-medium text-foreground">
              {t(activeSlide.titleKey)}
            </p>
            <p className="text-xs leading-relaxed text-ink-2">
              {t(activeSlide.captionKey)}
            </p>
          </div>

          {/* Right: discreet pause/resume control + 3 academic micro-fragments */}
          <div className="flex flex-wrap items-center justify-between gap-4 lg:col-span-4 lg:justify-end">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-muted-foreground lg:justify-end">
              <span>{t("heroEyebrow1")}</span>
              <span aria-hidden="true">·</span>
              <span>{t("heroEyebrow2")}</span>
              <span aria-hidden="true">·</span>
              <span>{t("heroEyebrow3")}</span>
            </div>

            <button
              type="button"
              onClick={() => setPausedManually((value) => !value)}
              aria-label={
                pausedManually
                  ? t("heroResumeAutoplay")
                  : t("heroPauseAutoplay")
              }
              aria-pressed={pausedManually}
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border-strong bg-surface text-foreground transition-colors hover:border-burgundy hover:text-accent-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {pausedManually ? (
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 12 12"
                  fill="currentColor"
                  aria-hidden="true"
                  className="h-3 w-3"
                >
                  <path d="M3 2.25v7.5L9.5 6 3 2.25Z" />
                </svg>
              ) : (
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 12 12"
                  fill="currentColor"
                  aria-hidden="true"
                  className="h-3 w-3"
                >
                  <rect x="2.5" y="2.25" width="2.2" height="7.5" />
                  <rect x="7.3" y="2.25" width="2.2" height="7.5" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
