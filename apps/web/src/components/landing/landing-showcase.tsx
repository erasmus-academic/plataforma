"use client";

import { useTranslations } from "next-intl";
import { useCallback, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import {
  LANDING_MOTION,
  SHOWCASE_INTRO_MEDIA,
  SHOWCASE_SCENES,
} from "./landing-media";
import { LandingMediaFrame } from "./landing-media-frame";
import {
  clamp01,
  lerp,
  type ScrollScrubContext,
  useIsEditorialDesktop,
  usePrefersReducedMotion,
  useScrollScrub,
} from "./use-scroll-motion";

export function LandingShowcase() {
  const t = useTranslations("Home");
  const isDesktop = useIsEditorialDesktop();
  const reducedMotion = usePrefersReducedMotion();
  const useChoreography = isDesktop && !reducedMotion;

  const introContainerRef = useRef<HTMLDivElement>(null);
  const introFrameRef = useRef<HTMLDivElement>(null);
  const introMediaInnerRef = useRef<HTMLDivElement>(null);
  const introTitleRef = useRef<HTMLDivElement>(null);
  const introLineRef = useRef<HTMLDivElement>(null);

  const galleryRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const cardMediaRefs = useRef<(HTMLDivElement | null)[]>([]);
  const cardArticleRefs = useRef<(HTMLElement | null)[]>([]);

  const [activeIndex, setActiveIndex] = useState(0);

  const onIntroScroll = useCallback(
    (container: HTMLDivElement, ctx: ScrollScrubContext) => {
      const frame = introFrameRef.current;
      const inner = introMediaInnerRef.current;
      const title = introTitleRef.current;
      const line = introLineRef.current;
      if (!frame || !inner || !title || !line) return;

      if (
        ctx.reducedMotion ||
        ctx.viewportWidth < LANDING_MOTION.desktopMinWidthPx
      ) {
        frame.style.clipPath = "inset(0px)";
        inner.style.transform = "scale(1)";
        title.style.opacity = "1";
        line.style.transform = "scaleX(1)";
        return;
      }

      const rect = container.getBoundingClientRect();
      const travel = Math.max(container.offsetHeight - ctx.viewportHeight, 1);
      const progress = clamp01(-rect.top / travel);

      // Phase A (0 -> 0.45): inset(20px) -> inset(0px) + scale(1.1 -> 1)
      const phaseA = clamp01(progress / 0.45);
      // Phase B (0.45 -> 1.0): morph clip-path toward first card column + fade title + draw 1px rule
      const phaseB = clamp01((progress - 0.45) / 0.55);

      if (progress <= 0.45) {
        const inset = lerp(20, 0, phaseA);
        frame.style.clipPath = `inset(${inset.toFixed(1)}px)`;
        inner.style.transform = `scale(${lerp(1.1, 1, phaseA).toFixed(4)})`;
        title.style.opacity = "1";
        title.style.transform = "translate3d(0, 0, 0)";
        line.style.transform = "scaleX(0)";
      } else {
        const topInset = lerp(0, 6, phaseB);
        const rightInset = lerp(0, 34, phaseB);
        const bottomInset = lerp(0, 6, phaseB);
        const leftInset = lerp(0, 9, phaseB);
        frame.style.clipPath = `inset(${topInset.toFixed(1)}% ${rightInset.toFixed(1)}% ${bottomInset.toFixed(1)}% ${leftInset.toFixed(1)}%)`;
        inner.style.transform = `scale(${lerp(1, 1.04, phaseB).toFixed(4)})`;
        title.style.opacity = lerp(1, 0, clamp01(phaseB * 1.4)).toFixed(3);
        title.style.transform = `translate3d(0, ${lerp(0, -32, phaseB).toFixed(1)}px, 0)`;
        line.style.transform = `scaleX(${phaseB.toFixed(3)})`;
      }
    },
    [],
  );

  const onGalleryScroll = useCallback(
    (gallery: HTMLDivElement, ctx: ScrollScrubContext) => {
      const progressBar = progressBarRef.current;

      if (
        ctx.reducedMotion ||
        ctx.viewportWidth < LANDING_MOTION.desktopMinWidthPx
      ) {
        if (progressBar) progressBar.style.transform = "scaleX(1)";
        for (const media of cardMediaRefs.current) {
          if (media) media.style.transform = "translate3d(0, 0, 0)";
        }
        gallery.style.opacity = "1";
        return;
      }

      const galleryRect = gallery.getBoundingClientRect();
      const totalTravel = Math.max(
        gallery.offsetHeight - ctx.viewportHeight * 0.5,
        1,
      );
      const galleryProgress = clamp01(
        (ctx.viewportHeight * 0.5 - galleryRect.top) / totalTravel,
      );
      if (progressBar) {
        progressBar.style.transform = `scaleX(${galleryProgress.toFixed(4)})`;
      }

      const viewportCenter = ctx.viewportHeight * 0.5;
      let closestIdx = 0;
      let closestDistance = Number.POSITIVE_INFINITY;

      for (let idx = 0; idx < SHOWCASE_SCENES.length; idx += 1) {
        const card = cardArticleRefs.current[idx];
        const media = cardMediaRefs.current[idx];
        if (!card) continue;
        const rect = card.getBoundingClientRect();
        const cardCenter = rect.top + rect.height * 0.5;
        const distance = Math.abs(cardCenter - viewportCenter);
        if (distance < closestDistance) {
          closestDistance = distance;
          closestIdx = idx;
        }

        if (media) {
          // Parallax +-10% across viewport traversal
          const localProgress = clamp01(
            (ctx.viewportHeight - rect.top) /
              Math.max(ctx.viewportHeight + rect.height, 1),
          );
          const shift = lerp(-10, 10, localProgress);
          media.style.transform = `translate3d(0, ${shift.toFixed(2)}%, 0)`;
        }
      }

      setActiveIndex((prev) => (prev === closestIdx ? prev : closestIdx));

      // Phase D: gentle exit easing as bottom of gallery leaves viewport
      const exitProgress = clamp01(
        (ctx.viewportHeight * 0.35 - galleryRect.bottom) /
          Math.max(ctx.viewportHeight * 0.45, 1),
      );
      gallery.style.opacity = lerp(1, 0.72, exitProgress).toFixed(3);
    },
    [],
  );

  useScrollScrub(introContainerRef, onIntroScroll, useChoreography);
  useScrollScrub(galleryRef, onGalleryScroll, useChoreography);

  const activeScene = SHOWCASE_SCENES[activeIndex] ?? SHOWCASE_SCENES[0];

  return (
    <section
      id="recorrido"
      className="relative z-20 border-t border-border bg-background"
    >
      {/* Desktop sticky intro (Phases A & B) */}
      {useChoreography ? (
        <div ref={introContainerRef} className="relative h-[180svh]">
          <div className="sticky top-0 h-[100svh] w-full overflow-hidden bg-background">
            <div
              ref={introFrameRef}
              className="relative h-full w-full overflow-hidden will-change-[clip-path]"
              style={{ clipPath: "inset(20px)" }}
            >
              <div
                ref={introMediaInnerRef}
                className="h-full w-full will-change-transform"
              >
                <LandingMediaFrame
                  src={SHOWCASE_INTRO_MEDIA.src}
                  alt={t(SHOWCASE_INTRO_MEDIA.altKey)}
                  variant={SHOWCASE_INTRO_MEDIA.variant}
                />
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-background/55"
              />
            </div>

            <div
              ref={introTitleRef}
              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-10 text-center will-change-[transform,opacity]"
            >
              <p className="mb-4 font-mono text-xs uppercase tracking-[0.14em] text-gold-text">
                {t("showcaseIntroLabel")}
              </p>
              <h2 className="max-w-4xl font-serif text-[clamp(34px,4.2vw,58px)] font-normal leading-[1.06] tracking-[-0.02em] text-foreground">
                {t("showcaseIntroTitle")}
              </h2>
            </div>

            <div
              ref={introLineRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-1/2 h-px origin-left bg-border-strong will-change-transform"
              style={{ transform: "scaleX(0)" }}
            />
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-[1440px] px-5 pt-20 pb-12 sm:px-8 lg:px-10">
          <p className="mb-3 font-mono text-xs uppercase tracking-[0.14em] text-gold-text">
            {t("showcaseIntroLabel")}
          </p>
          <h2 className="max-w-3xl font-serif text-[clamp(30px,4vw,48px)] font-normal leading-[1.1] tracking-[-0.02em] text-foreground">
            {t("showcaseIntroTitle")}
          </h2>
        </div>
      )}

      {/* Asymmetric 12-column editorial gallery (Phase C & D) */}
      <div
        ref={galleryRef}
        className="relative mx-auto w-full max-w-[1440px] px-5 pb-24 sm:px-8 lg:px-10 xl:pb-36"
      >
        {/* Sticky center rule + active title & progress bar on desktop */}
        {useChoreography && (
          <div className="pointer-events-none sticky top-1/2 z-20 -translate-y-1/2">
            <div className="relative h-px w-full bg-border">
              <div
                ref={progressBarRef}
                aria-hidden="true"
                className="h-px w-full origin-left bg-accent-text will-change-transform"
                style={{ transform: "scaleX(0)" }}
              />
            </div>

            <div className="mt-3 flex items-center justify-between gap-4">
              <div className="inline-flex items-center gap-4 border border-border bg-background/95 px-4 py-2.5">
                <span className="font-mono text-xs tracking-[0.12em] text-gold-text">
                  {activeScene.index} / 04
                </span>
                <span className="rounded-sm border border-border bg-stone px-2 py-0.5 font-mono text-xs text-ink-2">
                  {t(activeScene.tagKey)}
                </span>
                <span className="font-serif text-lg text-foreground">
                  {t(activeScene.titleKey)}
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-14 xl:grid-cols-12 xl:gap-y-32">
          {SHOWCASE_SCENES.map((scene, idx) => (
            <article
              key={scene.id}
              ref={(el) => {
                cardArticleRefs.current[idx] = el;
              }}
              className={cn(
                "group flex flex-col gap-4",
                scene.gridClassName,
                useChoreography && idx === 0 && "xl:-mt-16",
              )}
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden border border-border bg-surface sm:aspect-[0.87] xl:max-h-[calc(100svh-40px)]">
                <div
                  ref={(el) => {
                    cardMediaRefs.current[idx] = el;
                  }}
                  className={cn(
                    "absolute inset-x-0 will-change-transform",
                    useChoreography ? "-top-[10%] h-[120%]" : "inset-0 h-full",
                  )}
                >
                  <LandingMediaFrame
                    src={scene.src}
                    alt={t(scene.altKey)}
                    variant={scene.variant}
                    imgClassName="transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-baseline sm:justify-between">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs text-gold-text">
                      {scene.index}
                    </span>
                    <span className="font-mono text-xs uppercase tracking-[0.08em] text-ink-muted">
                      {t(scene.tagKey)}
                    </span>
                  </div>
                  <h3 className="font-serif text-[clamp(22px,2.2vw,30px)] font-normal leading-[1.15] text-foreground">
                    {t(scene.titleKey)}
                  </h3>
                </div>
                <p className="max-w-md text-sm leading-relaxed text-ink-2">
                  {t(scene.captionKey)}
                </p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
