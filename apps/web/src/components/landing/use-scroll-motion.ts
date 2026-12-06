"use client";

import { type RefObject, useEffect, useState } from "react";
import { LANDING_MOTION } from "./landing-media";

export function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function lerp(from: number, to: number, progress: number): number {
  return from + (to - from) * progress;
}

export interface ScrollFrameState {
  smoothScrollY: number;
  rawScrollY: number;
  scrollDelta: number;
}

type ScrollFrameCallback = (state: ScrollFrameState) => void;

const SCRUB_LERP_60HZ = 0.13;
const WHEEL_LERP_60HZ = 0.11;
const SETTLE_EPSILON_PX = 0.25;
const FRAME_MS_60HZ = 1000 / 60;

const subscribers = new Set<ScrollFrameCallback>();
let rafId: number | null = null;
let listenersBound = false;
let smoothScrollY = 0;
let smoothInitialized = false;
let lastFrameTime: number | null = null;

function prefersReducedMotionNow(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function normalizedLerpFactor(base60Hz: number, dtMs: number): number {
  const clampedDt = Math.min(Math.max(dtMs, 4), 50);
  return 1 - (1 - base60Hz) ** (clampedDt / FRAME_MS_60HZ);
}

function flushScrollFrame(timestamp: number) {
  rafId = null;
  if (typeof window === "undefined") return;

  const rawScrollY = window.scrollY;
  const reduced = prefersReducedMotionNow();

  if (reduced || !smoothInitialized) {
    smoothScrollY = rawScrollY;
    smoothInitialized = true;
    lastFrameTime = null;
  } else {
    const dt =
      lastFrameTime === null ? FRAME_MS_60HZ : timestamp - lastFrameTime;
    const alpha = normalizedLerpFactor(SCRUB_LERP_60HZ, dt);
    smoothScrollY += (rawScrollY - smoothScrollY) * alpha;
    if (Math.abs(rawScrollY - smoothScrollY) < SETTLE_EPSILON_PX) {
      smoothScrollY = rawScrollY;
      lastFrameTime = null;
    } else {
      lastFrameTime = timestamp;
    }
  }

  const state: ScrollFrameState = {
    smoothScrollY,
    rawScrollY,
    scrollDelta: rawScrollY - smoothScrollY,
  };

  for (const callback of subscribers) {
    callback(state);
  }

  if (
    subscribers.size > 0 &&
    !reduced &&
    Math.abs(window.scrollY - smoothScrollY) >= SETTLE_EPSILON_PX
  ) {
    rafId = window.requestAnimationFrame(flushScrollFrame);
  } else {
    lastFrameTime = null;
  }
}

function scheduleScrollFrame() {
  if (rafId !== null || typeof window === "undefined") return;
  rafId = window.requestAnimationFrame(flushScrollFrame);
}

function handleWindowResize() {
  if (typeof window !== "undefined") {
    smoothScrollY = window.scrollY;
    smoothInitialized = true;
    lastFrameTime = null;
  }
  scheduleScrollFrame();
}

function bindWindowListeners() {
  if (listenersBound || typeof window === "undefined") return;
  smoothScrollY = window.scrollY;
  smoothInitialized = true;
  lastFrameTime = null;
  window.addEventListener("scroll", scheduleScrollFrame, { passive: true });
  window.addEventListener("resize", handleWindowResize, { passive: true });
  listenersBound = true;
}

function unbindWindowListeners() {
  if (!listenersBound || typeof window === "undefined") return;
  window.removeEventListener("scroll", scheduleScrollFrame);
  window.removeEventListener("resize", handleWindowResize);
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  smoothInitialized = false;
  lastFrameTime = null;
  listenersBound = false;
}

/**
 * Registers a callback on the shared passive `scroll` + `resize` damped rAF
 * loop. Continues easing smoothly after wheel ticks and stops automatically
 * once `smoothScrollY` settles within 0.25px (0% idle CPU).
 */
export function subscribeScrollFrame(
  callback: ScrollFrameCallback,
): () => void {
  if (typeof window === "undefined") return () => {};
  subscribers.add(callback);
  bindWindowListeners();
  scheduleScrollFrame();
  return () => {
    subscribers.delete(callback);
    if (subscribers.size === 0) {
      unbindWindowListeners();
    }
  };
}

/** Respects `prefers-reduced-motion: reduce` reactively on the client. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return reduced;
}

/** Tracks whether the viewport meets the desktop editorial breakpoint (>=1024px). */
export function useIsEditorialDesktop(): boolean {
  const [desktop, setDesktop] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia(
      `(min-width: ${LANDING_MOTION.desktopMinWidthPx}px)`,
    );
    const update = () => setDesktop(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return desktop;
}

export interface ScrollScrubContext {
  viewportWidth: number;
  viewportHeight: number;
  /** Damped scrollY on motion-safe clients; raw window.scrollY in reduced-motion. */
  scrollY: number;
  rawScrollY: number;
  /** `rawScrollY - scrollY`: add to a non-sticky element's `rect.top`/`rect.bottom` for smooth damped rects. */
  scrollDelta: number;
  reducedMotion: boolean;
}

/**
 * Drives GPU-only DOM mutations (`transform`, `opacity`, `clipPath`) from a
 * single shared damped rAF scroll loop without per-frame React re-renders.
 */
export function useScrollScrub<T extends HTMLElement>(
  ref: RefObject<T | null>,
  onFrame: (element: T, ctx: ScrollScrubContext) => void,
  enabled = true,
): void {
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (!enabled) return;
    const element = ref.current;
    if (!element || typeof window === "undefined") return;

    const run = (state: ScrollFrameState) => {
      const current = ref.current;
      if (!current) return;
      onFrame(current, {
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        scrollY: reducedMotion ? state.rawScrollY : state.smoothScrollY,
        rawScrollY: state.rawScrollY,
        scrollDelta: reducedMotion ? 0 : state.scrollDelta,
        reducedMotion,
      });
    };

    if (reducedMotion) {
      const raw = window.scrollY;
      run({ smoothScrollY: raw, rawScrollY: raw, scrollDelta: 0 });
      return;
    }

    return subscribeScrollFrame(run);
  }, [ref, onFrame, enabled, reducedMotion]);
}

function isInsideScrollableContainer(
  target: EventTarget | null,
  deltaY: number,
): boolean {
  if (!(target instanceof HTMLElement)) return false;
  let current: HTMLElement | null = target;
  while (
    current &&
    current !== document.body &&
    current !== document.documentElement
  ) {
    if (
      current.id === "landing-drawer" ||
      current.getAttribute("role") === "dialog"
    ) {
      return true;
    }
    const style = window.getComputedStyle(current);
    const overflowY = style.overflowY;
    if (
      (overflowY === "auto" ||
        overflowY === "scroll" ||
        overflowY === "overlay") &&
      current.scrollHeight > current.clientHeight + 1
    ) {
      const canScrollDown =
        deltaY > 0 &&
        current.scrollTop + current.clientHeight < current.scrollHeight - 1;
      const canScrollUp = deltaY < 0 && current.scrollTop > 1;
      if (canScrollDown || canScrollUp) {
        return true;
      }
    }
    current = current.parentElement;
  }
  return false;
}

const SCROLL_CANCEL_KEYS = new Set([
  "ArrowDown",
  "ArrowUp",
  "PageDown",
  "PageUp",
  " ",
  "Home",
  "End",
]);

/**
 * Optional desktop smooth wheel scroll (60/120/144Hz dt-normalized lerp).
 * Active exclusively on fine-pointer desktop viewports when reduced-motion is
 * off; never hijacks keyboard navigation, scrollbar dragging, internal
 * scroll containers, or hash anchor jumps.
 */
export function useSmoothDesktopWheel(enabled = true): void {
  const isDesktop = useIsEditorialDesktop();
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (!enabled || !isDesktop || reducedMotion) return;
    if (typeof window === "undefined" || !window.matchMedia) return;
    if (!window.matchMedia("(pointer: fine)").matches) return;

    let currentY = window.scrollY;
    let targetY = window.scrollY;
    let wheelRafId: number | null = null;
    let wheelLastTime: number | null = null;
    let lastWrittenY = window.scrollY;

    const stopWheelAnimation = () => {
      if (wheelRafId !== null) {
        window.cancelAnimationFrame(wheelRafId);
        wheelRafId = null;
      }
      wheelLastTime = null;
      currentY = window.scrollY;
      targetY = window.scrollY;
      lastWrittenY = window.scrollY;
    };

    const step = (timestamp: number) => {
      wheelRafId = null;
      const dt =
        wheelLastTime === null ? FRAME_MS_60HZ : timestamp - wheelLastTime;
      wheelLastTime = timestamp;

      const factor = normalizedLerpFactor(WHEEL_LERP_60HZ, dt);
      currentY += (targetY - currentY) * factor;

      if (Math.abs(targetY - currentY) < 0.5) {
        currentY = targetY;
        lastWrittenY = currentY;
        window.scrollTo(0, currentY);
        wheelLastTime = null;
        return;
      }

      lastWrittenY = currentY;
      window.scrollTo(0, currentY);
      wheelRafId = window.requestAnimationFrame(step);
    };

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
      if (document.body.style.overflow === "hidden") return;
      if (isInsideScrollableContainer(event.target, event.deltaY)) return;

      let delta = event.deltaY;
      if (event.deltaMode === 1) {
        delta *= 32;
      } else if (event.deltaMode === 2) {
        delta *= window.innerHeight * 0.85;
      }

      event.preventDefault();

      if (wheelRafId === null) {
        currentY = window.scrollY;
        targetY = window.scrollY;
        wheelLastTime = null;
      }

      const maxScroll = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      targetY = Math.max(0, Math.min(maxScroll, targetY + delta));

      if (wheelRafId === null) {
        wheelRafId = window.requestAnimationFrame(step);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (SCROLL_CANCEL_KEYS.has(event.key)) {
        stopWheelAnimation();
      }
    };

    const onAnchorClick = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('a[href^="#"]')) {
        stopWheelAnimation();
      }
    };

    const onExternalScroll = () => {
      if (wheelRafId !== null && Math.abs(window.scrollY - lastWrittenY) > 4) {
        stopWheelAnimation();
      }
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown, { passive: true });
    window.addEventListener("pointerdown", stopWheelAnimation, {
      passive: true,
    });
    window.addEventListener("touchstart", stopWheelAnimation, {
      passive: true,
    });
    window.addEventListener("hashchange", stopWheelAnimation, {
      passive: true,
    });
    window.addEventListener("click", onAnchorClick, { passive: true });
    window.addEventListener("scroll", onExternalScroll, { passive: true });

    return () => {
      stopWheelAnimation();
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", stopWheelAnimation);
      window.removeEventListener("touchstart", stopWheelAnimation);
      window.removeEventListener("hashchange", stopWheelAnimation);
      window.removeEventListener("click", onAnchorClick);
      window.removeEventListener("scroll", onExternalScroll);
    };
  }, [enabled, isDesktop, reducedMotion]);
}

export interface UseRevealOnceOptions {
  /** Reveal immediately after mount via double rAF (ideal for above-the-fold Hero titles). */
  immediate?: boolean;
}

/** One-shot IntersectionObserver (or immediate mount) hook for masked editorial reveals. */
export function useRevealOnce<T extends HTMLElement>(
  ref: RefObject<T | null>,
  options?: UseRevealOnceOptions,
): boolean {
  const immediate = options?.immediate ?? false;
  const reducedMotion = usePrefersReducedMotion();
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (reducedMotion) {
      setRevealed(true);
      return;
    }

    if (immediate) {
      if (typeof window === "undefined") {
        setRevealed(true);
        return;
      }
      let innerRaf = 0;
      const outerRaf = window.requestAnimationFrame(() => {
        innerRaf = window.requestAnimationFrame(() => {
          setRevealed(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(outerRaf);
        if (innerRaf) window.cancelAnimationFrame(innerRaf);
      };
    }

    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setRevealed(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setRevealed(true);
            observer.disconnect();
            break;
          }
        }
      },
      {
        rootMargin: LANDING_MOTION.revealRootMargin,
        threshold: 0.08,
      },
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, reducedMotion, immediate]);

  return revealed;
}
