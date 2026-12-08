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

const SCRUB_LERP_60HZ = 0.18;
const HERO_WHEEL_LERP_60HZ = 0.145;
const WHEEL_LERP_60HZ = 0.088;
const WHEEL_SETTLE_EPSILON_PX = 0.6;
const SETTLE_EPSILON_PX = 0.25;
const FRAME_MS_60HZ = 1000 / 60;

const subscribers = new Set<ScrollFrameCallback>();
let rafId: number | null = null;
let listenersBound = false;
let smoothScrollY = 0;
let smoothInitialized = false;
let lastFrameTime: number | null = null;
let isSmoothWheelActive = false;

function normalizedLerpFactor(base60Hz: number, dtMs: number): number {
  const clampedDt = Math.min(Math.max(dtMs, 4), 50);
  return 1 - (1 - base60Hz) ** (clampedDt / FRAME_MS_60HZ);
}

function flushScrollFrame(timestamp: number) {
  rafId = null;
  if (typeof window === "undefined") return;

  const rawScrollY = window.scrollY;

  if (isSmoothWheelActive || !smoothInitialized) {
    // When the smooth wheel driver is already lerping window.scrollY, pass
    // rawScrollY straight through (scrollDelta = 0) to avoid double-lag.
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
    !isSmoothWheelActive &&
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
 * Registers a callback on the shared passive `scroll` + `resize` rAF loop.
 * Passes `window.scrollY` directly while the Lenis-profile smooth wheel is
 * active (zero double-lag) and applies a single light damping pass (`0.18`)
 * for scrollbar/keyboard/trackpad scroll, settling to 0% idle CPU.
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
  scrollY: number;
  rawScrollY: number;
  /** `rawScrollY - scrollY`: add to a non-sticky element's `rect.top`/`rect.bottom` for smooth rects. */
  scrollDelta: number;
}

/**
 * Drives GPU-only DOM mutations (`transform`, `opacity`, `clipPath`) from a
 * single shared rAF scroll loop without per-frame React re-renders.
 */
export function useScrollScrub<T extends HTMLElement>(
  ref: RefObject<T | null>,
  onFrame: (element: T, ctx: ScrollScrubContext) => void,
  enabled = true,
): void {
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
        scrollY: state.smoothScrollY,
        rawScrollY: state.rawScrollY,
        scrollDelta: state.scrollDelta,
      });
    };

    return subscribeScrollFrame(run);
  }, [ref, onFrame, enabled]);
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
 * Desktop smooth wheel scroll with Lenis-like easing (`0.088` @ 60Hz,
 * dt-normalized across 60/120/144Hz displays, `0.6px` settle threshold).
 * Active on fine-pointer desktop viewports; never hijacks keyboard navigation,
 * scrollbar dragging, internal scroll containers, or hash anchor jumps.
 */
export function useSmoothDesktopWheel(enabled = true): void {
  const isDesktop = useIsEditorialDesktop();

  useEffect(() => {
    if (!enabled || !isDesktop) return;
    if (typeof window === "undefined" || !window.matchMedia) return;
    if (!window.matchMedia("(pointer: fine)").matches) return;

    let currentY = window.scrollY;
    let targetY = window.scrollY;
    let wheelLerp = WHEEL_LERP_60HZ;
    let wheelRafId: number | null = null;
    let wheelLastTime: number | null = null;
    let lastWrittenY = window.scrollY;

    const stopWheelAnimation = () => {
      if (wheelRafId !== null) {
        window.cancelAnimationFrame(wheelRafId);
        wheelRafId = null;
      }
      isSmoothWheelActive = false;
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

      const factor = normalizedLerpFactor(wheelLerp, dt);
      currentY += (targetY - currentY) * factor;

      if (Math.abs(targetY - currentY) < WHEEL_SETTLE_EPSILON_PX) {
        currentY = targetY;
        lastWrittenY = currentY;
        window.scrollTo(0, currentY);
        smoothScrollY = window.scrollY;
        smoothInitialized = true;
        isSmoothWheelActive = false;
        wheelLastTime = null;
        scheduleScrollFrame();
        return;
      }

      lastWrittenY = currentY;
      window.scrollTo(0, currentY);
      scheduleScrollFrame();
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

      wheelLerp =
        Math.min(currentY, targetY) < window.innerHeight
          ? HERO_WHEEL_LERP_60HZ
          : WHEEL_LERP_60HZ;
      isSmoothWheelActive = true;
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
  }, [enabled, isDesktop]);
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
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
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
  }, [ref, immediate]);

  return revealed;
}
