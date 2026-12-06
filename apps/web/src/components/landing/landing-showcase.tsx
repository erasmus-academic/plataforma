"use client";

import { useTranslations } from "next-intl";
import { useCallback, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import {
  LANDING_MOTION,
  SHOWCASE_INTRO_MEDIA,
  SHOWCASE_SCENES,
  type ShowcaseSceneConfig,
} from "./landing-media";
import { LandingMediaFrame } from "./landing-media-frame";
import { RevealLine } from "./reveal-line";
import {
  clamp01,
  lerp,
  type ScrollScrubContext,
  useIsEditorialDesktop,
  usePrefersReducedMotion,
  useRevealOnce,
  useScrollScrub,
} from "./use-scroll-motion";

function ShowcaseCard({
  scene,
  idx,
  useChoreography,
  reducedMotion,
  setArticleRef,
  setMediaRef,
}: {
  scene: ShowcaseSceneConfig;
  idx: number;
  useChoreography: boolean;
  reducedMotion: boolean;
  setArticleRef: (el: HTMLElement | null) => void;
  setMediaRef: (el: HTMLDivElement | null) => void;
}) {
  const t = useTranslations("Home");
  const localRef = useRef<HTMLElement>(null);
  const revealed = useRevealOnce(localRef);

  const assignArticleRef = useCallback(
    (el: HTMLElement | null) => {
      localRef.current = el;
      setArticleRef(el);
    },
    [setArticleRef],
  );

  return (
    <article
      ref={assignArticleRef}
      className={cn(
        "group flex flex-col gap-4",
        scene.gridClassName,
        useChoreography && idx === 0 && "lg:pt-8",
      )}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden border border-border bg-stone sm:aspect-[0.87] lg:max-h-[calc(100svh-40px)]">
        <div
          ref={setMediaRef}
          className={cn(
            "absolute inset-x-0 will-change-transform",
            useChoreography ? "-top-[14%] h-[128%]" : "inset-0 h-full",
          )}
        >
          <div
            className={cn(
              "h-full w-full will-change-transform",
              !reducedMotion &&
                "transition-transform duration-[900ms] ease-[cubic-bezier(0.16,1,0.3,1)]",
            )}
            style={
              reducedMotion
                ? undefined
                : { transform: revealed ? "scale(1)" : "scale(1.06)" }
            }
          >
            <LandingMediaFrame
              src={scene.src}
              alt={t(scene.altKey)}
              variant={scene.variant}
              objectPosition={scene.objectPosition}
              imgClassName="transition-transform duration-[900ms] ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:scale-[1.04]"
            />
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-baseline sm:justify-between">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-accent-text">
              {scene.index}
            </span>
            <span className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">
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
  );
}

export function LandingShowcase() {
  const t = useTranslations("Home");
  const isDesktop = useIsEditorialDesktop();
  const reducedMotion = usePrefersReducedMotion();
  const useChoreography = isDesktop && !reducedMotion;

  const sectionRef = useRef<HTMLElement>(null);
  const introSentinelRef = useRef<HTMLDivElement>(null);
  const introContainerRef = useRef<HTMLDivElement>(null);
  const introFrameRef = useRef<HTMLDivElement>(null);
  const introMediaInnerRef = useRef<HTMLDivElement>(null);
  const introTitleRef = useRef<HTMLDivElement>(null);
  const introLineRef = useRef<HTMLDivElement>(null);

  const galleryRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const cardMediaRefs = useRef<(HTMLDivElement | null)[]>([]);
  const cardArticleRefs = useRef<(HTMLElement | null)[]>([]);

  const introRevealed = useRevealOnce(introSentinelRef);
  const [pillState, setPillState] = useState({
    activeIndex: 0,
    changes: 0,
  });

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
        frame.style.clipPath = "inset(0%)";
        inner.style.transform = "scale(1)";
        title.style.opacity = "1";
        title.style.transform = "none";
        line.style.transform = "scaleX(1)";
        return;
      }

      const rect = container.getBoundingClientRect();
      const smoothTop = rect.top + ctx.scrollDelta;
      const travel = Math.max(container.offsetHeight - ctx.viewportHeight, 1);
      const progress = clamp01(-smoothTop / travel);

      // Phase A (0 -> 0.42): inset(14% 12% 14% 12%) -> inset(0%) + scale(1.14 -> 1.0) + title rise
      const phaseA = clamp01(progress / 0.42);
      // Phase B (0.42 -> 1.0): morph clip-path toward asymmetric gallery + lift/fade title + center rule unfold
      const phaseB = clamp01((progress - 0.42) / 0.58);

      if (progress <= 0.42) {
        const verticalInset = lerp(14, 0, phaseA);
        const horizontalInset = lerp(12, 0, phaseA);
        frame.style.clipPath = `inset(${verticalInset.toFixed(2)}% ${horizontalInset.toFixed(2)}% ${verticalInset.toFixed(2)}% ${horizontalInset.toFixed(2)}%)`;
        inner.style.transform = `scale(${lerp(1.14, 1, phaseA).toFixed(4)})`;
        title.style.opacity = "1";
        title.style.transform = `translate3d(0, ${lerp(32, 0, phaseA).toFixed(1)}px, 0)`;
        line.style.transform = "scaleX(0)";
      } else {
        const topInset = lerp(0, 8, phaseB);
        const rightInset = lerp(0, 38, phaseB);
        const bottomInset = lerp(0, 8, phaseB);
        const leftInset = lerp(0, 6, phaseB);
        frame.style.clipPath = `inset(${topInset.toFixed(2)}% ${rightInset.toFixed(2)}% ${bottomInset.toFixed(2)}% ${leftInset.toFixed(2)}%)`;
        inner.style.transform = `scale(${lerp(1, 1.05, phaseB).toFixed(4)})`;
        title.style.opacity = lerp(1, 0, clamp01(phaseB * 1.45)).toFixed(3);
        title.style.transform = `translate3d(0, ${lerp(0, -48, phaseB).toFixed(1)}px, 0)`;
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
        return;
      }

      const galleryRect = gallery.getBoundingClientRect();
      const gallerySmoothTop = galleryRect.top + ctx.scrollDelta;
      const totalTravel = Math.max(
        gallery.offsetHeight - ctx.viewportHeight * 0.5,
        1,
      );
      const galleryProgress = clamp01(
        (ctx.viewportHeight * 0.5 - gallerySmoothTop) / totalTravel,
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
        const smoothTop = rect.top + ctx.scrollDelta;
        const cardCenter = smoothTop + rect.height * 0.5;
        const distance = Math.abs(cardCenter - viewportCenter);
        if (distance < closestDistance) {
          closestDistance = distance;
          closestIdx = idx;
        }

        if (media) {
          // Visible +-14% parallax traversal inside h-[128%] -top-[14%] frame
          const localProgress = clamp01(
            (ctx.viewportHeight - smoothTop) /
              Math.max(ctx.viewportHeight + rect.height, 1),
          );
          const shift = lerp(-14, 14, localProgress);
          media.style.transform = `translate3d(0, ${shift.toFixed(2)}%, 0)`;
        }
      }

      setPillState((prev) =>
        prev.activeIndex === closestIdx
          ? prev
          : { activeIndex: closestIdx, changes: prev.changes + 1 },
      );
    },
    [],
  );

  useScrollScrub(introContainerRef, onIntroScroll, useChoreography);
  useScrollScrub(galleryRef, onGalleryScroll, useChoreography);

  const activeScene =
    SHOWCASE_SCENES[pillState.activeIndex] ?? SHOWCASE_SCENES[0];

  return (
    <section
      ref={sectionRef}
      id="recorrido"
      className="relative z-20 border-t border-border-strong bg-background text-foreground"
    >
      <div
        ref={introSentinelRef}
        aria-hidden="true"
        className="pointer-events-none h-px w-full"
      />
      {/* Desktop sticky intro (Phases A & B) with natural daylight photo & warm cream editorial plate */}
      {useChoreography ? (
        <div ref={introContainerRef} className="relative h-[240svh]">
          <div className="sticky top-0 h-[100svh] w-full overflow-hidden bg-background">
            <div
              ref={introFrameRef}
              className="relative h-full w-full overflow-hidden border border-border-strong bg-stone will-change-[clip-path]"
              style={{ clipPath: "inset(14% 12% 14% 12%)" }}
            >
              <div
                ref={introMediaInnerRef}
                className="h-full w-full will-change-transform"
                style={{ transform: "scale(1.14)" }}
              >
                <LandingMediaFrame
                  src={SHOWCASE_INTRO_MEDIA.src}
                  alt={t(SHOWCASE_INTRO_MEDIA.altKey)}
                  variant={SHOWCASE_INTRO_MEDIA.variant}
                  objectPosition={SHOWCASE_INTRO_MEDIA.objectPosition}
                />
              </div>
            </div>

            <div
              ref={introTitleRef}
              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center will-change-[transform,opacity]"
            >
              <div className="max-w-3xl border border-border-strong bg-stone/95 px-7 py-5 text-foreground md:px-10 md:py-7">
                <p className="mb-3 font-mono text-xs uppercase tracking-[0.14em] text-accent-text">
                  <RevealLine revealed={introRevealed} delayMs={0}>
                    {t("showcaseIntroLabel")}
                  </RevealLine>
                </p>
                <h2 className="font-serif text-[clamp(30px,3.8vw,52px)] font-normal leading-[1.08] tracking-[-0.02em] text-foreground">
                  <RevealLine revealed={introRevealed} delayMs={90}>
                    {t("showcaseIntroTitle")}
                  </RevealLine>
                </h2>
              </div>
            </div>

            <div
              ref={introLineRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-1/2 h-px origin-center bg-burgundy will-change-transform"
              style={{ transform: "scaleX(0)" }}
            />
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-[1440px] px-5 pt-20 pb-12 sm:px-8 lg:px-10">
          <p className="mb-3 font-mono text-xs uppercase tracking-[0.14em] text-accent-text">
            <RevealLine revealed={introRevealed} delayMs={0}>
              {t("showcaseIntroLabel")}
            </RevealLine>
          </p>
          <h2 className="max-w-3xl font-serif text-[clamp(30px,4vw,48px)] font-normal leading-[1.1] tracking-[-0.02em] text-foreground">
            <RevealLine revealed={introRevealed} delayMs={90}>
              {t("showcaseIntroTitle")}
            </RevealLine>
          </h2>
        </div>
      )}

      {/* Asymmetric 12-column editorial gallery (Phase C) */}
      <div
        ref={galleryRef}
        className="relative mx-auto w-full max-w-[1440px] px-5 pb-24 sm:px-8 lg:px-10 lg:pb-36"
      >
        {/* Zero-height sticky center rule + animated compact pill overlay on desktop */}
        {useChoreography && (
          <div className="pointer-events-none sticky top-[48vh] z-30 h-0 overflow-visible">
            <div className="relative h-px w-full bg-border-strong">
              <div
                ref={progressBarRef}
                aria-hidden="true"
                className="h-px w-full origin-left bg-burgundy will-change-transform"
                style={{ transform: "scaleX(0)" }}
              />
            </div>

            <div className="mt-3 flex items-center justify-between gap-4">
              <div className="inline-flex items-center gap-4 overflow-hidden border border-border-strong bg-stone/95 px-4 py-2.5 text-foreground">
                <span
                  key={`pill-${activeScene.id}`}
                  className={cn(
                    "inline-flex items-center gap-4",
                    pillState.changes > 0 && "landing-pill-enter",
                  )}
                >
                  <span className="font-mono text-xs tracking-[0.12em] text-accent-text">
                    {activeScene.index} / 04
                  </span>
                  <span className="rounded-sm border border-border-strong bg-background px-2 py-0.5 font-mono text-xs text-ink-2">
                    {t(activeScene.tagKey)}
                  </span>
                  <span className="font-serif text-lg text-foreground">
                    {t(activeScene.titleKey)}
                  </span>
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-14 lg:grid-cols-12 lg:gap-y-32">
          {SHOWCASE_SCENES.map((scene, idx) => (
            <ShowcaseCard
              key={scene.id}
              scene={scene}
              idx={idx}
              useChoreography={useChoreography}
              reducedMotion={reducedMotion}
              setArticleRef={(el) => {
                cardArticleRefs.current[idx] = el;
              }}
              setMediaRef={(el) => {
                cardMediaRefs.current[idx] = el;
              }}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
