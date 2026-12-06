"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import { DashboardPreview } from "./dashboard-preview";
import { EditorialButton } from "./editorial-button";
import { CAPABILITY_ITEMS, LANDING_MOTION } from "./landing-media";
import { LandingMediaFrame } from "./landing-media-frame";
import { RevealLine } from "./reveal-line";
import {
  type ScrollScrubContext,
  usePrefersReducedMotion,
  useRevealOnce,
  useScrollScrub,
} from "./use-scroll-motion";

export function LandingPlatform() {
  const t = useTranslations("Home");
  const reducedMotion = usePrefersReducedMotion();

  const platformHeadingRef = useRef<HTMLHeadingElement>(null);
  const capabilitiesHeadingRef = useRef<HTMLHeadingElement>(null);
  const capabilitiesSectionRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<(HTMLLIElement | null)[]>([]);

  const platformRevealed = useRevealOnce(platformHeadingRef);
  const capabilitiesRevealed = useRevealOnce(capabilitiesHeadingRef);

  const [activeIndex, setActiveIndex] = useState(0);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const currentIdx = hoveredIndex ?? activeIndex;
  const [mediaTransition, setMediaTransition] = useState({
    displayed: 0,
    previous: 0,
    changeCount: 0,
  });

  useEffect(() => {
    setMediaTransition((prev) => {
      if (prev.displayed === currentIdx) return prev;
      return {
        displayed: currentIdx,
        previous: prev.displayed,
        changeCount: prev.changeCount + 1,
      };
    });
  }, [currentIdx]);

  const onCapabilitiesScroll = useCallback(
    (_element: HTMLDivElement, ctx: ScrollScrubContext) => {
      if (
        ctx.reducedMotion ||
        ctx.viewportWidth < LANDING_MOTION.desktopMinWidthPx
      ) {
        return;
      }

      const center = ctx.viewportHeight * 0.5;
      let closestIdx = 0;
      let closestDistance = Number.POSITIVE_INFINITY;

      for (let idx = 0; idx < CAPABILITY_ITEMS.length; idx += 1) {
        const row = rowRefs.current[idx];
        if (!row) continue;
        const rect = row.getBoundingClientRect();
        const rowCenter = rect.top + ctx.scrollDelta + rect.height * 0.5;
        const distance = Math.abs(rowCenter - center);
        if (distance < closestDistance) {
          closestDistance = distance;
          closestIdx = idx;
        }
      }

      setActiveIndex((prev) => (prev === closestIdx ? prev : closestIdx));
    },
    [],
  );

  useScrollScrub(capabilitiesSectionRef, onCapabilitiesScroll);

  const activeCapability =
    CAPABILITY_ITEMS[mediaTransition.displayed] ?? CAPABILITY_ITEMS[0];
  const previousCapability =
    CAPABILITY_ITEMS[mediaTransition.previous] ?? CAPABILITY_ITEMS[0];
  const animateCurtain = !reducedMotion && mediaTransition.changeCount > 0;

  return (
    <section id="plataforma" className="relative z-20">
      {/* Part A: warm academic stone editorial workspace showcase */}
      <div className="border-t border-border-strong bg-stone py-24 sm:py-32">
        <div className="mx-auto w-full max-w-[1440px] px-5 sm:px-8 lg:px-10">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-5">
              <p className="font-mono text-xs uppercase tracking-[0.12em] text-gold-text">
                <RevealLine revealed={platformRevealed} delayMs={0}>
                  {t("platformLabel")}
                </RevealLine>
              </p>
              <h2
                ref={platformHeadingRef}
                className="mt-3 font-serif text-[clamp(30px,3.6vw,48px)] font-normal leading-[1.08] tracking-[-0.02em] text-foreground"
              >
                <RevealLine revealed={platformRevealed} delayMs={90}>
                  {t("platformHeading")}
                </RevealLine>
              </h2>
            </div>

            <div className="flex flex-col items-start gap-6 lg:col-span-6 lg:col-start-7">
              <p className="max-w-2xl text-md leading-relaxed text-ink-2">
                {t("platformBody")}
              </p>
              <EditorialButton href="/registro" label={t("platformCta")} />
            </div>
          </div>

          <div className="mt-14">
            <DashboardPreview />
          </div>
        </div>
      </div>

      {/* Part B: cream alabaster sticky-preview capabilities list */}
      <div
        ref={capabilitiesSectionRef}
        className="border-y border-border-strong bg-background py-24 text-foreground sm:py-32 lg:py-36"
      >
        <div className="mx-auto w-full max-w-[1440px] px-5 sm:px-8 lg:px-10">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-10 lg:col-start-2">
              <p className="mb-4 font-mono text-xs uppercase tracking-[0.14em] text-gold-text">
                <RevealLine revealed={capabilitiesRevealed} delayMs={0}>
                  {t("capabilitiesEyebrow")}
                </RevealLine>
              </p>
              <h2
                ref={capabilitiesHeadingRef}
                className="font-serif text-[clamp(30px,3.6vw,50px)] font-normal leading-[1.1] tracking-[-0.02em] text-foreground"
              >
                <RevealLine
                  as="span"
                  revealed={capabilitiesRevealed}
                  delayMs={90}
                  className="max-w-full"
                >
                  {t("capabilitiesHeadingStart")}
                </RevealLine>{" "}
                <RevealLine
                  as="span"
                  revealed={capabilitiesRevealed}
                  delayMs={180}
                  className="max-w-full"
                >
                  <em className="italic text-accent-text">
                    {t("capabilitiesHeadingAccent")}
                  </em>
                </RevealLine>{" "}
                <RevealLine
                  as="span"
                  revealed={capabilitiesRevealed}
                  delayMs={270}
                  className="max-w-full"
                >
                  {t("capabilitiesHeadingEnd")}
                </RevealLine>
              </h2>
            </div>
          </div>

          <div className="mt-16 grid grid-cols-1 items-start gap-12 lg:mt-24 lg:grid-cols-12 lg:gap-8">
            {/* Left sticky aspect-[0.9] photographic preview frame (visible from row 01 through row 04) */}
            <div className="lg:sticky lg:top-28 lg:col-span-3 lg:self-start">
              <div className="relative aspect-[0.9] w-full max-w-[340px] overflow-hidden border border-border-strong bg-stone">
                {/* Base previous layer prevents blank flashes during curtain reveal */}
                {animateCurtain && (
                  <div className="absolute inset-0" aria-hidden="true">
                    <LandingMediaFrame
                      src={previousCapability.src}
                      alt={t(previousCapability.altKey)}
                      variant={previousCapability.variant}
                      objectPosition={previousCapability.objectPosition}
                      decorative
                    />
                  </div>
                )}

                {/* Active photo curtain reveal + zoom-out */}
                <div
                  key={`${activeCapability.id}-${mediaTransition.changeCount}`}
                  className={cn(
                    "absolute inset-0 overflow-hidden",
                    animateCurtain && "landing-cap-curtain",
                  )}
                >
                  <div
                    className={cn(
                      "h-full w-full",
                      animateCurtain && "landing-cap-zoom",
                    )}
                  >
                    <LandingMediaFrame
                      src={activeCapability.src}
                      alt={t(activeCapability.altKey)}
                      variant={activeCapability.variant}
                      objectPosition={activeCapability.objectPosition}
                    />
                  </div>
                </div>
              </div>
              <p className="mt-3 max-w-[340px] text-xs leading-relaxed text-muted-foreground">
                {t(activeCapability.captionKey)}
              </p>
            </div>

            {/* Right 4 large editorial rows */}
            <ol
              className="lg:col-span-8 lg:col-start-5"
              onMouseLeave={() => setHoveredIndex(null)}
            >
              {CAPABILITY_ITEMS.map((item, idx) => {
                const isActive = idx === currentIdx;
                return (
                  <li
                    key={item.id}
                    ref={(el) => {
                      rowRefs.current[idx] = el;
                    }}
                    onMouseEnter={() => setHoveredIndex(idx)}
                    className="border-t border-border-strong last:border-b"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveIndex(idx);
                        setHoveredIndex(idx);
                      }}
                      onFocus={() => setHoveredIndex(idx)}
                      aria-current={isActive ? "step" : undefined}
                      className="group flex w-full cursor-pointer items-start justify-between gap-6 py-8 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring sm:py-10"
                    >
                      <div
                        className={cn(
                          "flex flex-col gap-3",
                          !reducedMotion &&
                            "transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
                          isActive && !reducedMotion && "translate-x-2",
                        )}
                      >
                        <span className="font-mono text-xs tracking-[0.12em] text-accent-text">
                          {item.index}
                        </span>
                        <span
                          className={cn(
                            "font-serif text-[clamp(26px,3.2vw,44px)] font-normal leading-[1.08] tracking-[-0.015em] transition-colors duration-300 group-hover:text-foreground group-focus-visible:text-foreground",
                            isActive || reducedMotion
                              ? "text-foreground"
                              : "text-muted-foreground",
                          )}
                        >
                          {t(item.titleKey)}
                        </span>
                        <p
                          className={cn(
                            "max-w-xl text-sm leading-relaxed transition-colors duration-300 group-hover:text-ink-2 group-focus-visible:text-ink-2",
                            isActive || reducedMotion
                              ? "text-ink-2"
                              : "text-muted-foreground",
                          )}
                        >
                          {t(item.bodyKey)}
                        </p>
                      </div>

                      <span
                        key={`${item.id}-badge-${isActive ? "active" : "idle"}`}
                        aria-hidden="true"
                        className={cn(
                          "mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-colors duration-300",
                          isActive
                            ? cn(
                                "border-burgundy bg-burgundy text-on-burgundy",
                                !reducedMotion &&
                                  mediaTransition.changeCount > 0 &&
                                  "landing-cap-badge-pop",
                              )
                            : "scale-90 border-border-strong bg-stone text-foreground group-hover:border-burgundy group-hover:text-accent-text",
                        )}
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
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
