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
  usePrefersReducedMotion,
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
  const reducedMotion = usePrefersReducedMotion();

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
      const contentEl = contentRef.current;
      if (!parallaxEl) return;

      const isDesktop = ctx.viewportWidth >= LANDING_MOTION.desktopMinWidthPx;
      if (ctx.reducedMotion || !isDesktop || ctx.viewportHeight <= 0) {
        parallaxEl.style.transform = "translate3d(0, 0, 0) scale(1)";
        if (contentEl) {
          contentEl.style.transform = "translate3d(0, 0, 0) scale(1)";
        }
        return;
      }

      const progress = clamp01(ctx.scrollY / ctx.viewportHeight);
      const mediaShiftPx = lerp(0, ctx.viewportHeight * 0.18, progress);
      const mediaScale = lerp(1, 1.06, progress);
      parallaxEl.style.transform = `translate3d(0, ${mediaShiftPx.toFixed(1)}px, 0) scale(${mediaScale.toFixed(4)})`;

      if (contentEl) {
        const contentShiftPx = lerp(0, 44, progress);
        const contentScale = lerp(1, 0.96, progress);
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
      className={cn(
        "relative z-0 flex h-auto min-h-[100svh] w-full flex-col justify-between overflow-hidden bg-stone text-foreground lg:h-[100svh] lg:min-h-[680px]",
        !reducedMotion && "lg:sticky lg:top-0",
      )}
    >
      {/* Full-bleed scrubbed photographic canvas (natural daylight, zero dark veil) */}
      <div
        ref={parallaxRef}
        className="pointer-events-none absolute inset-x-0 -top-[20%] h-[140%] will-change-transform"
        aria-hidden="true"
      >
        <div
          className={cn(
            "relative h-full w-full will-change-transform",
            !reducedMotion &&
              "transition-transform duration-[1200ms] ease-[cubic-bezier(0.16,1,0.3,1)]",
          )}
          style={
            reducedMotion
              ? undefined
              : { transform: mountedRevealed ? "scale(1)" : "scale(1.1)" }
          }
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
        className="absolute inset-0 z-[1] cursor-pointer border-0 bg-transparent p-0"
      />

      {/* Editorial content layer matching v1 vertical rhythm on warm cream plates */}
      <div
        ref={contentRef}
        className="pointer-events-none relative z-10 flex w-full flex-1 flex-col justify-between pt-[70px] will-change-transform"
      >
        {/* Top spacer keeps photographic breathing room beneath fixed 70px header */}
        <div className="h-16 lg:h-4" />

        {/* Mid-height 12-col eyebrow ribbon on clean warm cream */}
        <div className="my-12 w-full border-y border-border-strong bg-stone/90 px-4 py-2.5 text-foreground md:px-5 lg:my-0">
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-12 sm:gap-4">
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-foreground sm:col-span-4">
              <RevealLine revealed={mountedRevealed} delayMs={0}>
                {t("heroEyebrow1")}
              </RevealLine>
            </p>
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-foreground sm:col-span-4 sm:text-center">
              <RevealLine revealed={mountedRevealed} delayMs={90}>
                {t("heroEyebrow2")}
              </RevealLine>
            </p>
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-foreground sm:col-span-4 sm:text-right">
              <RevealLine revealed={mountedRevealed} delayMs={180}>
                {t("heroEyebrow3")}
              </RevealLine>
            </p>
          </div>
        </div>

        {/* Bottom 12-col editorial band (3 | 6 | 3) on clean warm cream plate */}
        <div className="pointer-events-auto w-full border-t border-border-strong bg-stone/95 px-4 pt-5 pb-6 text-foreground md:px-5 md:pt-6 md:pb-7">
          <div className="grid grid-cols-1 items-end gap-6 lg:grid-cols-12 lg:gap-6">
            {/* Left (3 cols): index + pause button + 3 aspect-[1.4] scene mini-selectors + caption */}
            <div className="flex flex-col gap-3 overflow-hidden lg:col-span-3">
              <RevealLine revealed={mountedRevealed} delayMs={180}>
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
              </RevealLine>

              <RevealLine revealed={mountedRevealed} delayMs={270}>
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
                          "group relative aspect-[1.4] cursor-pointer overflow-hidden border bg-background transition-all duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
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
              </RevealLine>

              <p className="text-xs leading-relaxed text-ink-2">
                {t(activeSlide.captionKey)}
              </p>
            </div>

            {/* Center (6 cols): unique H1 of `/` in Vollkorn */}
            <div className="lg:col-span-6">
              <h1 className="font-serif text-[clamp(32px,4vw,54px)] font-normal leading-[1.04] tracking-[-0.02em] text-foreground">
                <RevealLine revealed={mountedRevealed} delayMs={90}>
                  {t("heroHeadingLead")}
                </RevealLine>
                <RevealLine revealed={mountedRevealed} delayMs={180}>
                  <em className="italic text-accent-text">
                    {t("heroHeadingAccent")}
                  </em>
                </RevealLine>
              </h1>
            </div>

            {/* Right (3 cols): EditorialButton CTA + secondary anchor + mandatory academic disclaimer */}
            <div className="flex flex-col items-start gap-3.5 lg:col-span-3 lg:items-end lg:text-right">
              <RevealLine revealed={mountedRevealed} delayMs={180}>
                <EditorialButton
                  href="/registro"
                  label={t("heroPrimaryCta")}
                  className="text-foreground"
                />
              </RevealLine>
              <RevealLine revealed={mountedRevealed} delayMs={270}>
                <Link
                  href="#plataforma"
                  className="rounded-sm border-b border-border-strong pb-0.5 text-xs font-medium text-ink-2 transition-colors hover:border-accent-text hover:text-accent-text focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  {t("heroSecondaryCta")}
                </Link>
              </RevealLine>
              <p className="text-xs text-muted-foreground">{t("disclaimer")}</p>
            </div>
          </div>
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
