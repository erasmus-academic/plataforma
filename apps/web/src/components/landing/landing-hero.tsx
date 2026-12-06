"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import { EditorialButton } from "./editorial-button";
import { HERO_SLIDES, LANDING_MOTION } from "./landing-media";
import { LandingMediaFrame } from "./landing-media-frame";
import { RevealLine } from "./reveal-line";
import {
  clamp01,
  lerp,
  type ScrollScrubContext,
  useRevealOnce,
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

  const sectionRef = useRef<HTMLElement>(null);
  const parallaxRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const mountedRevealed = useRevealOnce(sectionRef, { immediate: true });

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

  const selectSlide = useCallback((nextIndex: number) => {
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
    setInTransition(true);
  }, []);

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

  const autoplayPaused = pausedByInteraction || pausedManually;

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
      const contentEl = contentRef.current;
      if (!parallaxEl) return;

      const isDesktop = ctx.viewportWidth >= LANDING_MOTION.desktopMinWidthPx;
      if (!isDesktop || ctx.viewportHeight <= 0) {
        parallaxEl.style.transform = "translate3d(0, 0, 0) scale(1)";
        if (contentEl) {
          contentEl.style.transform = "translate3d(0, 0, 0) scale(1)";
        }
        return;
      }

      const progress = clamp01(ctx.scrollY / ctx.viewportHeight);
      const mediaShiftPx = lerp(0, ctx.viewportHeight * 0.12, progress);
      const mediaScale = lerp(1, 1.05, progress);
      parallaxEl.style.transform = `translate3d(0, ${mediaShiftPx.toFixed(1)}px, 0) scale(${mediaScale.toFixed(4)})`;

      if (contentEl) {
        const contentShiftPx = lerp(0, 36, progress);
        const contentScale = lerp(1, 0.97, progress);
        contentEl.style.transform = `translate3d(0, ${contentShiftPx.toFixed(1)}px, 0) scale(${contentScale.toFixed(4)})`;
      }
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
      className="relative z-0 flex w-full flex-col bg-stone text-foreground lg:sticky lg:top-0 lg:h-[100svh] lg:min-h-[680px] lg:justify-end lg:overflow-hidden"
    >
      {/* Clean protagonist photographic canvas:
          - iPhone (< md): 50svh top stage below fixed header
          - iPad (md..lg): 58svh top stage below fixed header
          - Desktop (>= lg): full-bleed 100svh behind compact bottom cream plate */}
      <div className="relative mt-[70px] h-[50svh] min-h-[320px] w-full shrink-0 overflow-hidden bg-stone md:h-[58svh] md:min-h-[400px] lg:absolute lg:inset-0 lg:mt-0 lg:h-full lg:min-h-0">
        <div
          ref={parallaxRef}
          className="pointer-events-none relative h-full w-full will-change-transform lg:absolute lg:inset-x-0 lg:-top-[12.5%] lg:h-[125%]"
          aria-hidden="true"
        >
          <div
            className="relative h-full w-full transition-transform duration-[1200ms] ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform"
            style={{ transform: mountedRevealed ? "scale(1)" : "scale(1.1)" }}
          >
            {previousSlide && (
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
              className="absolute inset-0 overflow-hidden transition-transform duration-1000 ease-[cubic-bezier(0.76,0,0.24,1)]"
              style={{
                transform: inTransition
                  ? `translate3d(0, ${slideState.direction === 1 ? "100%" : "-100%"}, 0)`
                  : "translate3d(0, 0, 0)",
              }}
            >
              <div
                className="h-full w-full transition-transform duration-1000 ease-[cubic-bezier(0.76,0,0.24,1)]"
                style={{
                  transform: inTransition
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
                  decorative
                />
              </div>
            </div>
          </div>
        </div>

        {/* Click-to-advance backdrop target (non-interactive for keyboard; controls below handle keyboard) */}
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => selectSlide(slideState.currentIndex + 1)}
          className="absolute inset-0 z-[2] cursor-pointer border-0 bg-transparent p-0"
        />
      </div>

      {/* Bottom editorial cream plate:
          - Desktop (>= lg): compact 3|6|3 band + integrated top micro-strip (~75-80% clean photo above)
          - iPad (md..lg): 2-column 7|5 band (H1+disclaimer | CTAs+selectors)
          - iPhone (< md): H1 first -> compact CTA row -> compact selector/pause row -> disclaimer */}
      <div
        ref={contentRef}
        className="relative z-10 w-full border-t border-border-strong bg-stone px-4 pt-4 pb-5 text-foreground will-change-transform md:px-6 md:py-5 lg:bg-stone/95 lg:px-5 lg:py-4 xl:py-5"
      >
        {/* Desktop-only integrated compact 3-fragment eyebrow header inside bottom plate */}
        <div className="mb-3 hidden border-b border-border pb-2.5 lg:grid lg:grid-cols-12 lg:gap-4">
          <p className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground lg:col-span-4">
            <RevealLine revealed={mountedRevealed} delayMs={0}>
              {t("heroEyebrow1")}
            </RevealLine>
          </p>
          <p className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground lg:col-span-4 lg:text-center">
            <RevealLine revealed={mountedRevealed} delayMs={90}>
              {t("heroEyebrow2")}
            </RevealLine>
          </p>
          <p className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground lg:col-span-4 lg:text-right">
            <RevealLine revealed={mountedRevealed} delayMs={180}>
              {t("heroEyebrow3")}
            </RevealLine>
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-12 md:items-end md:gap-5 lg:gap-6">
          {/* Unique H1 of `/`: first on iPhone, left 7 cols on iPad, center 6 cols on desktop */}
          <div className="order-1 md:order-none md:col-span-7 md:col-start-1 md:row-span-2 md:self-end lg:col-span-6 lg:col-start-4 lg:row-span-1 lg:row-start-1">
            <h1 className="font-serif text-[30px] font-normal leading-[1.06] tracking-[-0.02em] text-foreground md:text-[36px] lg:text-[clamp(30px,3.2vw,46px)] lg:leading-[1.04]">
              <RevealLine revealed={mountedRevealed} delayMs={90}>
                {t("heroHeadingLead")}
              </RevealLine>
              <RevealLine revealed={mountedRevealed} delayMs={180}>
                <em className="italic text-accent-text">
                  {t("heroHeadingAccent")}
                </em>
              </RevealLine>
            </h1>
            <p className="mt-3 hidden text-xs text-muted-foreground md:block lg:hidden">
              {t("disclaimer")}
            </p>
          </div>

          {/* CTAs: compact row under H1 on iPhone, top-right on iPad, right 3 cols on desktop */}
          <div className="order-2 flex flex-wrap items-center gap-x-5 gap-y-2.5 md:order-none md:col-span-5 md:col-start-8 md:row-start-1 md:flex-col md:items-end md:gap-2.5 md:text-right lg:col-span-3 lg:col-start-10 lg:row-start-1 lg:gap-3">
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
            <p className="hidden text-xs text-muted-foreground lg:block">
              {t("disclaimer")}
            </p>
          </div>

          {/* Scene selectors + counter + manual pause control (WCAG 2.2.2) */}
          <div className="order-3 flex items-center justify-between gap-3 border-t border-border pt-3 md:order-none md:col-span-5 md:col-start-8 md:row-start-2 md:flex-col md:items-end md:gap-2.5 md:border-t-0 md:pt-0 lg:col-span-3 lg:col-start-1 lg:row-start-1 lg:items-start lg:gap-2.5">
            <div className="order-2 flex items-center gap-2.5 md:order-1">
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
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-border-strong bg-background text-foreground transition-colors hover:border-burgundy hover:text-accent-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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

            <div className="order-1 flex items-center gap-1.5 md:order-2 lg:grid lg:w-full lg:max-w-[228px] lg:grid-cols-3 lg:gap-2">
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
                      "group relative h-9 w-12 shrink-0 cursor-pointer overflow-hidden border bg-background transition-all duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:aspect-[1.55] lg:h-auto lg:w-full",
                      isActive
                        ? "border-burgundy opacity-100"
                        : "border-border-strong opacity-65 hover:opacity-100",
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

            <p className="hidden text-xs leading-snug text-ink-2 lg:order-3 lg:block">
              {t(activeSlide.captionKey)}
            </p>
          </div>

          {/* Mobile-only mandatory academic disclaimer */}
          <p className="order-4 text-xs text-muted-foreground md:hidden">
            {t("disclaimer")}
          </p>
        </div>
      </div>

      {/* Bottom 3px burgundy progress bar */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[3px] bg-border-strong/70"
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
    </section>
  );
}
