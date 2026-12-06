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
      if (!isDesktop || ctx.viewportHeight <= 0) {
        content.style.transform = "none";
        content.style.opacity = "1";
        return;
      }

      const rect = section.getBoundingClientRect();
      const smoothTop = rect.top + ctx.scrollDelta;

      // At scrollY = 0 and before Manifesto starts exiting upward, keep strictly opacity: 1 and transform: none.
      if (ctx.scrollY <= 1 || smoothTop >= 0) {
        content.style.transform = "none";
        content.style.opacity = "1";
        return;
      }

      const exitProgress = clamp01(-smoothTop / Math.max(rect.height * 0.9, 1));
      const translateYPercent = lerp(0, 22, exitProgress);
      const scale = lerp(1, 0.94, exitProgress);

      // Keep opacity strictly 1 so WCAG 2.2 AA contrast holds at every scroll position.
      content.style.transform = `translate3d(0, ${translateYPercent.toFixed(2)}%, 0) scale(${scale.toFixed(4)})`;
      content.style.opacity = "1";
    },
    [],
  );

  useScrollScrub(sectionRef, onManifestoScroll);

  return (
    <section
      ref={sectionRef}
      className="relative z-10 flex min-h-0 items-center overflow-x-clip border-t border-border-strong bg-stone py-16 sm:py-24 lg:min-h-[85svh] lg:py-36"
    >
      <div
        ref={contentRef}
        className="mx-auto w-full max-w-[1440px] px-5 will-change-transform sm:px-8 lg:px-10"
      >
        <div className="clearfix">
          <div
            data-revealed={headingRevealed ? "true" : "false"}
            className="landing-media-curtain mb-6 aspect-[1.72] w-full overflow-hidden border border-border-strong bg-background md:float-left md:mr-8 md:mb-3 md:h-[103px] md:w-auto"
          >
            <div className="landing-media-curtain__inner h-full w-full">
              <LandingMediaFrame
                src={MANIFESTO_MEDIA.src}
                alt={t(MANIFESTO_MEDIA.altKey)}
                variant={MANIFESTO_MEDIA.variant}
                objectPosition={MANIFESTO_MEDIA.objectPosition}
              />
            </div>
          </div>

          <h2
            ref={headingRef}
            className="font-serif text-[clamp(34px,4vw,56px)] font-normal leading-[1.08] tracking-[-0.02em] text-foreground"
          >
            <RevealLine
              as="span"
              revealed={headingRevealed}
              delayMs={0}
              className="max-w-full"
            >
              {t("manifestoHeadingStart")}
            </RevealLine>{" "}
            <RevealLine
              as="span"
              revealed={headingRevealed}
              delayMs={90}
              className="max-w-full"
            >
              <em className="italic text-accent-text">
                {t("manifestoHeadingAccent")}
              </em>
            </RevealLine>{" "}
            <RevealLine
              as="span"
              revealed={headingRevealed}
              delayMs={180}
              className="max-w-full"
            >
              {t("manifestoHeadingEnd")}
            </RevealLine>
          </h2>
        </div>

        <div className="clear-both mt-16 grid grid-cols-1 gap-8 border-t border-border-strong pt-8 lg:mt-24 lg:grid-cols-12 lg:gap-6">
          <div className="lg:col-span-3">
            <p className="font-mono text-xs uppercase tracking-[0.12em] text-gold-text">
              {t("manifestoLabel")}
            </p>
          </div>

          <div className="lg:col-span-3">
            <p className="text-sm leading-relaxed text-muted-foreground">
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
