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
  const parallaxRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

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

  const onHeroScroll = useCallback(
    (_element: HTMLElement, ctx: ScrollScrubContext) => {
      const parallaxEl = parallaxRef.current;
      const veilEl = veilRef.current;
      const contentEl = contentRef.current;
      if (!parallaxEl || !veilEl || !contentEl) return;

      if (ctx.reducedMotion || ctx.viewportHeight <= 0) {
        parallaxEl.style.transform = "translate3d(0, 0, 0)";
        veilEl.style.opacity = "0.52";
        contentEl.style.transform = "translate3d(0, 0, 0)";
        return;
      }

      const progress = clamp01(ctx.scrollY / ctx.viewportHeight);
      const mediaShiftPercent = lerp(-12.5, 12.5, progress);
      const veilOpacity = lerp(0.5, 0.86, progress);
      const contentShiftPx = lerp(0, 72, progress);

      parallaxEl.style.transform = `translate3d(0, ${mediaShiftPercent}%, 0)`;
      veilEl.style.opacity = veilOpacity.toFixed(3);
      contentEl.style.transform = `translate3d(0, ${contentShiftPx}px, 0)`;
    },
    [],
  );

  useScrollScrub(sectionRef, onHeroScroll);

  const activeSlide = HERO_SLIDES[slideState.currentIndex] ?? HERO_SLIDES[0];
  const previousSlide =
    slideState.previousIndex !== null
      ? (HERO_SLIDES[slideState.previousIndex] ?? null)
      : null;

  return (
    <section
      ref={sectionRef}
      data-dark-section="true"
      className="landing-dark-band relative flex h-[100svh] min-h-[640px] w-full flex-col justify-between overflow-hidden"
    >
      {/* Full-bleed scrubbed background canvas */}
      <div
        ref={parallaxRef}
        className="pointer-events-none absolute inset-x-0 -top-[12.5%] h-[125%] will-change-transform"
        aria-hidden="true"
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
              priority
              decorative
            />
          </div>
        </div>
      </div>

      {/* Solid flat veil (zero gradients) scrubbed smoothly on scroll for WCAG AA legibility */}
      <div
        ref={veilRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-background opacity-50 will-change-[opacity]"
      />

      {/* Click-to-advance backdrop target (non-interactive for keyboard; controls below handle keyboard) */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => selectSlide(slideState.currentIndex + 1)}
        className="absolute inset-0 z-[1] cursor-pointer border-0 bg-transparent p-0"
      />

      {/* Editorial content layer */}
      <div
        ref={contentRef}
        className="pointer-events-none relative z-10 mx-auto flex h-full w-full max-w-[1440px] flex-col justify-between px-5 pt-24 pb-10 will-change-transform sm:px-8 lg:px-10"
      >
        {/* Top spacer keeps rhythm with fixed 70px header */}
        <div className="h-2" />

        {/* Mid-height 12-col product micro-fragments */}
        <div className="grid grid-cols-1 gap-2 border-y border-border/70 py-3 sm:grid-cols-12 sm:gap-4">
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-ink-2 sm:col-span-4">
            {t("heroEyebrow1")}
          </p>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-ink-2 sm:col-span-4 sm:text-center">
            {t("heroEyebrow2")}
          </p>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-ink-2 sm:col-span-4 sm:text-right">
            {t("heroEyebrow3")}
          </p>
        </div>

        {/* Bottom 12-col editorial band: selectors | H1 | CTA */}
        <div className="grid grid-cols-1 items-end gap-8 lg:grid-cols-12 lg:gap-6">
          {/* Left: aspect-[1.4] scene mini-selectors */}
          <div className="pointer-events-auto flex flex-col gap-3 lg:col-span-3">
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs tracking-[0.12em] text-accent-text">
                {activeSlide.index} / 03
              </span>
              <button
                type="button"
                onClick={() => setPausedManually((value) => !value)}
                aria-label={
                  pausedManually
                    ? t("heroResumeAutoplay")
                    : t("heroPauseAutoplay")
                }
                aria-pressed={pausedManually}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-border-strong bg-background/70 text-foreground transition-colors hover:border-accent-text hover:text-accent-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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

            <div className="grid max-w-[260px] grid-cols-3 gap-2">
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
                      "group relative aspect-[1.4] cursor-pointer overflow-hidden border bg-surface transition-all duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      isActive
                        ? "border-accent-text opacity-100"
                        : "border-border opacity-55 hover:opacity-90",
                    )}
                  >
                    <LandingMediaFrame
                      src={slide.src}
                      alt={t(slide.altKey)}
                      variant={slide.variant}
                      decorative
                      imgClassName="transition-transform duration-500 group-hover:scale-105"
                    />
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-ink-2">{t(activeSlide.captionKey)}</p>
          </div>

          {/* Center-right: unique H1 of `/` in Vollkorn */}
          <div className="pointer-events-auto lg:col-span-6">
            <h1 className="font-serif text-[clamp(36px,4.4vw,60px)] font-normal leading-[1.04] tracking-[-0.02em] text-foreground">
              {t("heroHeadingLead")}{" "}
              <em className="italic text-accent-text">
                {t("heroHeadingAccent")}
              </em>
            </h1>
          </div>

          {/* Far right: EditorialButton primary CTA + secondary anchor */}
          <div className="pointer-events-auto flex flex-col items-start gap-4 lg:col-span-3 lg:items-end lg:text-right">
            <EditorialButton
              href="/registro"
              label={t("heroPrimaryCta")}
              className="text-foreground"
            />
            <Link
              href="#plataforma"
              className="rounded-sm border-b border-border-strong pb-0.5 text-xs text-ink-2 transition-colors hover:border-accent-text hover:text-accent-text focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              {t("heroSecondaryCta")}
            </Link>
            <p className="text-xs text-ink-muted">{t("disclaimer")}</p>
          </div>
        </div>
      </div>

      {/* Bottom 3px progress bar */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[3px] bg-border/40"
      >
        <div
          key={`${slideState.transitionKey}-${autoplayPaused ? "p" : "r"}`}
          className="landing-hero-progress-bar h-full w-full bg-accent-text"
          style={{
            animationDuration: `${LANDING_MOTION.heroAutoAdvanceMs}ms`,
            animationPlayState: autoplayPaused ? "paused" : "running",
          }}
        />
      </div>
    </section>
  );
}
