"use client";

import { useTranslations } from "next-intl";
import { useCallback, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import { DashboardPreview } from "./dashboard-preview";
import { EditorialButton } from "./editorial-button";
import { CAPABILITY_ITEMS, LANDING_MOTION } from "./landing-media";
import { LandingMediaFrame } from "./landing-media-frame";
import {
  type ScrollScrubContext,
  usePrefersReducedMotion,
  useScrollScrub,
} from "./use-scroll-motion";

export function LandingPlatform() {
  const t = useTranslations("Home");
  const reducedMotion = usePrefersReducedMotion();

  const capabilitiesSectionRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<(HTMLLIElement | null)[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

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
        const rowCenter = rect.top + rect.height * 0.5;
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

  const currentIdx = hoveredIndex ?? activeIndex;
  const activeCapability = CAPABILITY_ITEMS[currentIdx] ?? CAPABILITY_ITEMS[0];

  return (
    <section id="plataforma" className="relative z-20">
      {/* Part A: light cream editorial workspace showcase */}
      <div className="border-t border-border bg-background py-24 sm:py-32">
        <div className="mx-auto w-full max-w-[1440px] px-5 sm:px-8 lg:px-10">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-5">
              <p className="font-mono text-xs uppercase tracking-[0.12em] text-gold-text">
                {t("platformLabel")}
              </p>
              <h2 className="mt-3 font-serif text-[clamp(30px,3.6vw,48px)] font-normal leading-[1.08] tracking-[-0.02em] text-foreground">
                {t("platformHeading")}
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

      {/* Part B: warm academic stone sticky-preview capabilities list */}
      <div
        ref={capabilitiesSectionRef}
        className="border-y border-border bg-stone py-24 text-foreground sm:py-32 lg:py-36"
      >
        <div className="mx-auto w-full max-w-[1440px] px-5 sm:px-8 lg:px-10">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-10 lg:col-start-2">
              <p className="mb-4 font-mono text-xs uppercase tracking-[0.14em] text-gold-text">
                {t("capabilitiesEyebrow")}
              </p>
              <h2 className="font-serif text-[clamp(30px,3.6vw,50px)] font-normal leading-[1.1] tracking-[-0.02em] text-foreground">
                {t("capabilitiesHeadingStart")}{" "}
                <em className="italic text-accent-text">
                  {t("capabilitiesHeadingAccent")}
                </em>{" "}
                {t("capabilitiesHeadingEnd")}
              </h2>
            </div>
          </div>

          <div className="mt-16 grid grid-cols-1 items-start gap-12 lg:mt-24 lg:grid-cols-12 lg:gap-8">
            {/* Left sticky aspect-[0.9] photographic preview frame */}
            <div className="lg:sticky lg:bottom-6 lg:col-span-3 lg:self-end">
              <div className="relative aspect-[0.9] w-full max-w-[340px] overflow-hidden border border-border bg-surface">
                {CAPABILITY_ITEMS.map((item, idx) => (
                  <div
                    key={item.id}
                    className={cn(
                      "absolute inset-0",
                      reducedMotion
                        ? "transition-none"
                        : "transition-opacity duration-500 ease-out",
                      idx === currentIdx
                        ? "opacity-100"
                        : "pointer-events-none opacity-0",
                    )}
                  >
                    <LandingMediaFrame
                      src={item.src}
                      alt={t(item.altKey)}
                      variant={item.variant}
                      objectPosition={item.objectPosition}
                      decorative={idx !== currentIdx}
                    />
                  </div>
                ))}
              </div>
              <p className="mt-3 max-w-[340px] text-xs leading-relaxed text-ink-muted">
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
                      <div className="flex flex-col gap-3">
                        <span className="font-mono text-xs tracking-[0.12em] text-accent-text">
                          {item.index}
                        </span>
                        <span
                          className={cn(
                            "font-serif text-[clamp(26px,3.2vw,44px)] font-normal leading-[1.08] tracking-[-0.015em] text-foreground transition-opacity duration-500 group-hover:opacity-100 group-focus-visible:opacity-100",
                            reducedMotion
                              ? "opacity-100"
                              : isActive
                                ? "opacity-100"
                                : "opacity-60",
                          )}
                        >
                          {t(item.titleKey)}
                        </span>
                        <p
                          className={cn(
                            "max-w-xl text-sm leading-relaxed transition-colors duration-300 group-hover:text-ink-2",
                            isActive || reducedMotion
                              ? "text-ink-2"
                              : "text-ink-muted",
                          )}
                        >
                          {t(item.bodyKey)}
                        </p>
                      </div>

                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-all duration-500 ease-out",
                          isActive
                            ? "scale-100 border-burgundy bg-burgundy text-on-burgundy"
                            : "scale-90 border-border-strong bg-surface text-foreground group-hover:border-burgundy group-hover:text-accent-text",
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
