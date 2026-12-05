"use client";

import { useTranslations } from "next-intl";
import { useCallback, useRef } from "react";
import { EditorialButton } from "./editorial-button";
import { LANDING_MOTION, MANIFESTO_MEDIA } from "./landing-media";
import { LandingMediaFrame } from "./landing-media-frame";
import { RevealLine } from "./reveal-line";
import {
  clamp01,
  lerp,
  type ScrollScrubContext,
  useRevealOnce,
  useScrollScrub,
} from "./use-scroll-motion";

export function LandingManifesto() {
  const t = useTranslations("Home");
  const sectionRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const headingRevealed = useRevealOnce(headingRef);

  const onManifestoScroll = useCallback(
    (section: HTMLElement, ctx: ScrollScrubContext) => {
      const content = contentRef.current;
      if (!content) return;

      const isDesktop = ctx.viewportWidth >= LANDING_MOTION.desktopMinWidthPx;
      if (ctx.reducedMotion || !isDesktop || ctx.viewportHeight <= 0) {
        content.style.transform = "translate3d(0, 0, 0) scale(1)";
        content.style.opacity = "1";
        return;
      }

      const rect = section.getBoundingClientRect();
      // Scrub exit as S1 scrolls above the top edge while S2 rises over it.
      const exitProgress = clamp01(-rect.top / Math.max(rect.height * 0.85, 1));
      const translateYPercent = lerp(0, 35, exitProgress);
      const scale = lerp(1, 0.985, exitProgress);
      const opacity = lerp(1, 0.15, exitProgress);

      content.style.transform = `translate3d(0, ${translateYPercent}%, 0) scale(${scale.toFixed(4)})`;
      content.style.opacity = opacity.toFixed(3);
    },
    [],
  );

  useScrollScrub(sectionRef, onManifestoScroll);

  return (
    <section
      ref={sectionRef}
      className="relative z-10 flex min-h-[85svh] items-center overflow-x-clip bg-background py-24 sm:py-32 lg:py-40"
    >
      <div
        ref={contentRef}
        className="mx-auto w-full max-w-[1440px] px-5 will-change-[transform,opacity] sm:px-8 lg:px-10"
      >
        <div className="clearfix">
          <div className="mb-6 aspect-[1.72] w-full overflow-hidden border border-border bg-surface md:float-left md:mr-8 md:mb-3 md:h-[103px] md:w-auto">
            <LandingMediaFrame
              src={MANIFESTO_MEDIA.src}
              alt={t(MANIFESTO_MEDIA.altKey)}
              variant={MANIFESTO_MEDIA.variant}
            />
          </div>

          <h2
            ref={headingRef}
            className="font-serif text-[clamp(34px,4vw,56px)] font-normal leading-[1.08] tracking-[-0.02em] text-foreground"
          >
            <RevealLine revealed={headingRevealed} className="inline">
              {t("manifestoHeadingStart")}{" "}
              <em className="italic text-accent-text">
                {t("manifestoHeadingAccent")}
              </em>{" "}
              {t("manifestoHeadingEnd")}
            </RevealLine>
          </h2>
        </div>

        <div className="mt-16 grid grid-cols-1 gap-8 border-t border-border pt-8 clear-both lg:mt-24 lg:grid-cols-12 lg:gap-6">
          <div className="lg:col-span-3">
            <p className="font-mono text-xs uppercase tracking-[0.12em] text-gold-text">
              {t("manifestoLabel")}
            </p>
          </div>

          <div className="lg:col-span-3">
            <p className="text-sm leading-relaxed text-ink-muted">
              {t("manifestoScope")}
            </p>
          </div>

          <div className="flex flex-col items-start gap-7 lg:col-span-6">
            <p className="max-w-2xl text-md leading-relaxed text-ink-2">
              {t("manifestoBody")}
            </p>
            <EditorialButton href="#recorrido" label={t("manifestoCta")} />
          </div>
        </div>
      </div>
    </section>
  );
}
