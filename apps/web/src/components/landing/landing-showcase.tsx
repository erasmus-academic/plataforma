"use client";

import { useTranslations } from "next-intl";
import { useCallback, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import { EditorialButton } from "./editorial-button";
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
  useRevealOnce,
  useScrollScrub,
} from "./use-scroll-motion";

function ShowcaseCard({
  scene,
  idx,
  isDesktop,
  setArticleRef,
  setFrameRef,
  setMediaRef,
}: {
  scene: ShowcaseSceneConfig;
  idx: number;
  isDesktop: boolean;
  setArticleRef: (el: HTMLElement | null) => void;
  setFrameRef?: (el: HTMLDivElement | null) => void;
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
        isDesktop && idx === 0 && "lg:pt-4",
      )}
    >
      <div
        ref={setFrameRef}
        className="relative aspect-[4/3] w-full overflow-hidden border border-border bg-stone md:max-h-[52svh] lg:aspect-[0.9] lg:max-h-[56svh]"
      >
        <div
          ref={setMediaRef}
          className={cn(
            "absolute inset-x-0 will-change-transform",
            isDesktop ? "-top-[14%] h-[128%]" : "inset-0 h-full",
          )}
        >
          <div
            className="h-full w-full transition-transform duration-[900ms] ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform"
            style={{ transform: revealed ? "scale(1)" : "scale(1.06)" }}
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

      <div className="flex flex-col gap-2 border-t border-border pt-3.5">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-3">
            <span className="shrink-0 whitespace-nowrap font-mono text-xs text-accent-text">
              {scene.index} / 04
            </span>
            <span className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">
              {t(scene.tagKey)}
            </span>
          </div>
          <h3 className="font-serif text-[clamp(22px,2.1vw,28px)] font-normal leading-[1.15] text-foreground">
            {t(scene.titleKey)}
          </h3>
        </div>
        <p className="max-w-lg text-sm leading-relaxed text-ink-2">
          {t(scene.captionKey)}
        </p>
      </div>
    </article>
  );
}

export function LandingShowcase() {
  const t = useTranslations("Home");
  const isDesktop = useIsEditorialDesktop();

  const sectionRef = useRef<HTMLElement>(null);
  const introSentinelRef = useRef<HTMLDivElement>(null);
  const introContainerRef = useRef<HTMLDivElement>(null);
  const introFrameRef = useRef<HTMLDivElement>(null);
  const introMediaInnerRef = useRef<HTMLDivElement>(null);
  const introTitleRef = useRef<HTMLDivElement>(null);
  const introLineRef = useRef<HTMLDivElement>(null);

  const galleryRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const firstCardFrameRef = useRef<HTMLDivElement | null>(null);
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

      if (ctx.viewportWidth < LANDING_MOTION.desktopMinWidthPx) {
        frame.style.clipPath = "inset(0px)";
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

      // Phase A (0 -> 0.42): inset(24px) -> inset(0px) + scale(1.12 -> 1.0)
      const phaseA = clamp01(progress / 0.42);
      // Phase B (0.42 -> 1.0): morph clip-path to exact measured Card 0 rect + lift/fade title + 12-col rule unfold
      const phaseB = clamp01((progress - 0.42) / 0.58);

      if (progress <= 0.42) {
        const padPx = lerp(24, 0, phaseA);
        frame.style.clipPath = `inset(${padPx.toFixed(1)}px ${padPx.toFixed(1)}px ${padPx.toFixed(1)}px ${padPx.toFixed(1)}px)`;
        inner.style.transform = `scale(${lerp(1.12, 1, phaseA).toFixed(4)})`;
        title.style.opacity = "1";
        title.style.transform = `translate3d(0, ${lerp(28, 0, phaseA).toFixed(1)}px, 0)`;
        line.style.transform = "scaleX(0)";
        return;
      }

      const cardFrame = firstCardFrameRef.current;
      let targetLeft = ctx.viewportWidth * 0.333;
      let targetRight = ctx.viewportWidth * 0.333;
      let targetTop = ctx.viewportHeight * 0.16;
      let targetBottom = ctx.viewportHeight * 0.16;

      if (cardFrame) {
        const cardRect = cardFrame.getBoundingClientRect();
        if (cardRect.width > 0 && cardRect.height > 0) {
          targetLeft = Math.max(0, cardRect.left);
          targetRight = Math.max(0, ctx.viewportWidth - cardRect.right);
          const clampedHeight = Math.min(
            cardRect.height,
            ctx.viewportHeight * 0.72,
          );
          targetTop = Math.max(48, (ctx.viewportHeight - clampedHeight) * 0.5);
          targetBottom = Math.max(
            48,
            ctx.viewportHeight - targetTop - clampedHeight,
          );
        }
      }

      const topPx = lerp(0, targetTop, phaseB);
      const rightPx = lerp(0, targetRight, phaseB);
      const bottomPx = lerp(0, targetBottom, phaseB);
      const leftPx = lerp(0, targetLeft, phaseB);

      frame.style.clipPath = `inset(${topPx.toFixed(1)}px ${rightPx.toFixed(1)}px ${bottomPx.toFixed(1)}px ${leftPx.toFixed(1)}px)`;
      inner.style.transform = `scale(${lerp(1, 1.04, phaseB).toFixed(4)})`;
      title.style.opacity = lerp(1, 0, clamp01(phaseB * 1.5)).toFixed(3);
      title.style.transform = `translate3d(0, ${lerp(0, -48, phaseB).toFixed(1)}px, 0)`;
      line.style.transform = `scaleX(${phaseB.toFixed(3)})`;
    },
    [],
  );

  const onGalleryScroll = useCallback(
    (gallery: HTMLDivElement, ctx: ScrollScrubContext) => {
      const progressBar = progressBarRef.current;

      if (ctx.viewportWidth < LANDING_MOTION.desktopMinWidthPx) {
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

  useScrollScrub(introContainerRef, onIntroScroll, isDesktop);
  useScrollScrub(galleryRef, onGalleryScroll, isDesktop);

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

      {/* Desktop 200svh sticky morph intro (Phases A & B) */}
      <div
        ref={introContainerRef}
        className="relative hidden h-[200svh] lg:block"
      >
        <div className="sticky top-0 h-[100svh] w-full overflow-hidden bg-background">
          <div
            ref={introFrameRef}
            className="relative h-full w-full overflow-hidden border border-border-strong bg-stone will-change-[clip-path]"
            style={{ clipPath: "inset(24px 24px 24px 24px)" }}
          >
            <div
              ref={introMediaInnerRef}
              className="h-full w-full will-change-transform"
              style={{ transform: "scale(1.12)" }}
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

          <div className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto w-full max-w-[1440px] px-10">
            <div
              ref={introLineRef}
              aria-hidden="true"
              className="h-px w-full origin-center bg-burgundy will-change-transform"
              style={{ transform: "scaleX(0)" }}
            />
          </div>
        </div>
      </div>

      {/* Mobile & Tablet clean editorial header */}
      <div className="mx-auto max-w-[1440px] px-5 pt-16 pb-10 sm:px-8 lg:hidden">
        <p className="mb-3 font-mono text-xs uppercase tracking-[0.14em] text-accent-text">
          <RevealLine revealed={introRevealed} delayMs={0}>
            {t("showcaseIntroLabel")}
          </RevealLine>
        </p>
        <h2 className="max-w-3xl font-serif text-[clamp(28px,4vw,44px)] font-normal leading-[1.1] tracking-[-0.02em] text-foreground">
          <RevealLine revealed={introRevealed} delayMs={90}>
            {t("showcaseIntroTitle")}
          </RevealLine>
        </h2>
      </div>

      {/* Asymmetric 12-column editorial gallery (tablet md: + desktop lg:) */}
      <div
        ref={galleryRef}
        className="relative mx-auto w-full max-w-[1440px] px-5 pb-16 sm:px-8 md:pb-24 lg:px-10 lg:pt-6 lg:pb-24"
      >
        {/* Zero-height sticky center rule + compact 12-col aligned cream metadata pill on desktop */}
        <div className="pointer-events-none sticky top-[48vh] z-30 hidden h-0 overflow-visible lg:block">
          <div className="relative h-px w-full bg-border-strong">
            <div
              ref={progressBarRef}
              aria-hidden="true"
              className="h-px w-full origin-left bg-burgundy will-change-transform"
              style={{ transform: "scaleX(0)" }}
            />
          </div>

          <div className="mt-3 grid grid-cols-12 items-center gap-6">
            <div className="col-span-8 inline-flex w-fit items-center gap-4 overflow-hidden border border-border-strong bg-stone/95 px-4 py-2 text-foreground">
              <span
                key={`pill-${activeScene.id}`}
                className={cn(
                  "inline-flex items-center gap-3.5",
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

        <div className="grid grid-cols-1 gap-10 md:grid-cols-12 md:gap-x-6 md:gap-y-14 lg:gap-y-16">
          {SHOWCASE_SCENES.map((scene, idx) => (
            <ShowcaseCard
              key={scene.id}
              scene={scene}
              idx={idx}
              isDesktop={isDesktop}
              setArticleRef={(el) => {
                cardArticleRefs.current[idx] = el;
              }}
              setFrameRef={
                idx === 0
                  ? (el) => {
                      firstCardFrameRef.current = el;
                    }
                  : undefined
              }
              setMediaRef={(el) => {
                cardMediaRefs.current[idx] = el;
              }}
            />
          ))}
        </div>

        {/* Section closing EditorialButton */}
        <div className="mt-12 flex justify-start border-t border-border pt-8 md:mt-16 lg:justify-center">
          <EditorialButton href="#plataforma" label={t("showcaseCta")} />
        </div>
      </div>
    </section>
  );
}
